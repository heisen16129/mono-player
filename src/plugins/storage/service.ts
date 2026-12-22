import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { Context, Service } from '@deepseek-ai/cordis';
import type { StorageRegistry, StorageBackend, StorageTransport, StorageOwner, PluginStorage } from '../../../packages/plugin-contracts/src/storage-kv';

interface BackendEntry { backend: StorageBackend; active: boolean; cleanups: Set<() => void> }
class Storage extends Service implements StorageRegistry {
  private state = { active: true, backends: new Map<string, BackendEntry>(), forms: new Map<string, unknown>() };
  constructor(ctx: Context) {
    super(ctx, 'mono.storage');
    ctx.effect(() => () => {
      this.state.active = false;
      for (const entry of this.state.backends.values()) { entry.active = false; for (const stop of [...entry.cleanups]) stop(); }
      this.state.backends.clear(); this.state.forms.clear();
    });
  }
  registerBackend(name: string, backend: StorageBackend): () => void {
    if (!this.state.active || !/^[a-z][a-z0-9-]{0,31}$/.test(name) || this.state.backends.has(name)) throw new Error('Storage backend unavailable or duplicate');
    const entry: BackendEntry = { backend, active: true, cleanups: new Set() };
    this.state.backends.set(name, entry);
    const release = this.ctx.effect(() => () => {
      entry.active = false; for (const stop of [...entry.cleanups]) stop();
      if (this.state.backends.get(name) === entry) this.state.backends.delete(name);
    });
    return () => { void release(); };
  }
  connectBackend(name: string, request: StorageTransport, owner: StorageOwner): PluginStorage {
    const entry = this.state.backends.get(name);
    if (!entry?.active) throw Object.assign(new Error(`Storage backend unavailable: ${name}`), { code: 'backend-not-found' });
    let live = true;
    const release = owner.effect(() => { live = false; entry.cleanups.delete(stopConnection); owner.onBackendClose?.(); });
    const stopConnection = () => release();
    entry.cleanups.add(stopConnection);
    return entry.backend.connect((method, params) => request(method, { ...params as object, backend: name }), {
      ...owner, active: () => live && owner.active() && this.state.active && entry.active,
      effect: cleanup => {
        const stopOwner = owner.effect(() => { entry.cleanups.delete(stop); cleanup(); });
        const stop = () => { stopOwner(); };
        entry.cleanups.add(stop); return stop;
      },
    });
  }
  mountForm(name: string, form: unknown): () => void {
    if (!this.state.active || this.state.forms.has(name)) throw Object.assign(new Error('Storage form already mounted'), { code: 'duplicate-mount' });
    this.state.forms.set(name, form);
    const release = this.ctx.effect(() => () => { if (this.state.forms.get(name) === form) this.state.forms.delete(name); });
    return () => { void release(); };
  }
  form(name: string): unknown {
    if (!this.state.forms.has(name)) throw Object.assign(new Error('Storage form is not mounted'), { code: 'form-not-mounted' });
    return this.ctx.reflect.trace(this.state.forms.get(name));
  }

}
export const name = 'mono.storage';
export const inject: string[] = clientInject(monoClientPackage);
export function apply(ctx: Context) { new Storage(ctx); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.storage': StorageRegistry } }
