import { Context, type Fiber, type Plugin } from '@deepseek-ai/cordis';
import { bindClientRevision } from './clientUpdateHandoffs';
import { bindConnectionTransport } from '../transports/context';
import { createHostConnection } from '../transports/host';
import { AuthorizedLoader } from './authorized-loader';
import type { Activation, LifecycleBridge } from './types';
import { watchClientConfig } from '../config/clientChanges';
import { snapshotEntryConfig } from './config';

interface Mounted {
  activation: Activation;
  fiber?: Fiber;
  creating: Promise<import('@deepseek-ai/cordis-plugin-loader').Entry | undefined>;
  reported?: 'running' | 'waiting';
  transition: Promise<void>;
  gateway?: ReturnType<typeof createHostConnection>;
}

/** Raised only after a failed plugin's native identity and fiber are retired. */
export class BuiltinActivationError extends Error {}

/** Only the host passes builtin code here; this is not a third-party loader. */
export class BuiltinRuntime {
  readonly context = new Context();
  private loaderFiber = this.context.plugin(AuthorizedLoader);
  get loader(): AuthorizedLoader { return this.context.get('loader') as AuthorizedLoader; }
  private loaderReady = Promise.resolve(this.loaderFiber).then(() => this.loader.initialize());
  private instances = new Map<string, Mounted>();
  private requestSequence = 0;
  private stopping = new Map<string, Promise<void>>();
  private closing?: Promise<void>;
  private detachStatus: () => void;

  async prepareIncludes(paths: readonly string[]) {
    await this.loaderReady;
    for (const path of paths) {
      if (this.closing) return;
      await this.loader.prepareInclude(path);
    }
  }
  async reconcileIncludes(paths: readonly string[]) {
    await this.loaderReady;
    if (this.closing) return;
    await this.loader.pruneIncludes(paths);
    await this.prepareIncludes(paths);
  }

  constructor(private bridge: LifecycleBridge) {
    this.detachStatus = this.context.on('internal/status', fiber => {
      for (const instance of this.instances.values()) {
        // Loader entries and status events refer to the same raw Fiber.
        if ((instance.fiber ?? this.loader?.fiber(instance.activation.manifest.id))?.ctx === fiber.ctx && !this.stopping.has(instance.activation.manifest.id)) {
          void this.reconcile(instance).catch(error => console.warn('Builtin lifecycle transition failed', instance.activation.manifest.id, error));
        }
      }
    }, { global: true });
  }

  private reconcile(instance: Mounted): Promise<void> {
    instance.transition = instance.transition.catch(() => {}).then(async () => {
      const { activation } = instance;
      const fiber = instance.fiber ?? this.loader.fiber(activation.manifest.id);
      if (!fiber) return;
      const id = activation.manifest.id;
      if (this.instances.get(id) !== instance || this.stopping.has(id)) return;
      // A dependency-triggered reactivation can fail after mount() has settled.
      if (fiber.state === 3) {
        await this.unmount(id);
        return;
      }
      // Cordis 4.0.5 exports FiberState as a TS const enum only. Its pinned
      // ACTIVE=2 and PENDING=0/UNLOADING=5 are verified by the probe tests.
      const state = fiber.state === 2 ? 'running' : fiber.state === 0 || fiber.state === 5 ? 'waiting' : undefined;
      if (!state || instance.reported === state) return;
      if (state === 'running') await this.bridge.ready(id, activation.instanceId);
      else await this.bridge.waiting(id, activation.instanceId);
      instance.reported = state;
    });
    return instance.transition;
  }

  async mount(activation: Activation, plugin: Plugin<void>): Promise<void> {
    if (activation.manifest.apiVersion !== 2 || !activation.manifest.id.startsWith('mono.') ||
        !activation.manifest.modules.length || activation.manifest.modules.some(module => module.runtime !== 'client')) {
      throw new Error('Builtin runtime requires app-owned API 2 Client modules');
    }
    await this.mountAdmitted(activation, plugin);
  }

  async mountClient(activation: Activation, plugin: Plugin<void>): Promise<void> {
    if (activation.manifest.apiVersion !== 2 || activation.manifest.id.startsWith('mono.') ||
        activation.manifest.modules.length !== 1 || activation.manifest.modules[0].runtime !== 'client') {
      throw new Error('Invalid host-admitted Client activation');
    }
    await this.mountAdmitted(activation, plugin);
  }

  private async mountAdmitted(activation: Activation, plugin: Plugin<void>): Promise<void> {
    if (this.closing) throw new Error('Plugin runtime is closing');
    const id = activation.manifest.id;
    if (this.instances.has(id) || this.stopping.has(id)) throw new Error('Plugin is already mounted or stopping');
    const config = snapshotEntryConfig(activation.config);
    const gateway = this.bridge.request ? createHostConnection({
      session: activation.instanceId,
      watchOwnConfig: activation.manifest.permissions.includes('config.read')
        ? changed => watchClientConfig(this.context, id, changed) : undefined,
      request: request => this.bridge.request!(activation, request),
      cancel: this.bridge.cancel ? requestId => this.bridge.cancel!(activation, requestId) : undefined,
    }, () => `gateway-${++this.requestSequence}`) : undefined;
    const creating = this.loaderReady.then(async () => {
      if (this.stopping.has(id) || this.instances.get(id) !== instance) return undefined;
      const path = activation.entryId ?? `include:${id}`;
      if (!/^include:(?:[a-z0-9][a-z0-9._-]{0,127}:)*[a-z0-9][a-z0-9._-]{0,127}$/.test(path)) throw new Error('Invalid host entry identity');
      await this.loader.prepareInclude(path.slice(0, path.lastIndexOf(':')));
      if (this.stopping.has(id) || this.instances.get(id) !== instance) return undefined;
      const parent = this.loader.contextFor(path);
      const pluginScope = this.bridge.extendContext?.(parent, activation) ?? parent;
      const caller = gateway ? bindConnectionTransport(pluginScope, gateway) : pluginScope;
      const scope = activation.packageRevision && !id.startsWith('mono.')
        ? bindClientRevision(caller, { id, revision: activation.packageRevision, installOrder: activation.installOrder }) : caller;
      return this.loader.mount(id, plugin, scope, config, path);
    });
    const instance: Mounted = { activation, creating, transition: Promise.resolve(), gateway };
    this.instances.set(id, instance);
    let pluginFailed = false;
    try {
      const entry = await creating;
      if (!entry) return;
      const fiber = instance.fiber = entry.fiber!;
      try { await fiber.await(); }
      catch (error) { pluginFailed = true; throw error; }
      // A concurrent stop may have revoked the activation while apply awaited.
      if (this.instances.get(id) !== instance || this.stopping.has(id)) return;
      await this.reconcile(instance);
    } catch (error) {
      if (!this.stopping.has(id)) await this.unmount(id);
      else await this.stopping.get(id);
      if (pluginFailed) throw new BuiltinActivationError('Builtin plugin failed to activate', { cause: error });
      throw error;
    }
  }

  unmount(id: string): Promise<void> {
    const pending = this.stopping.get(id);
    if (pending) return pending;
    const instance = this.instances.get(id);
    if (!instance) return Promise.resolve();
    const { activation } = instance;
    const stop = (async () => {
      // Native business authorization is revoked before JS resource cleanup.
      let acknowledge = true;
      try { await this.bridge.stop(id, activation.instanceId); }
      catch (error) {
        if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'PLUGIN_DISABLED') throw error;
        // A replaced instance is already revoked. Release only its own JS
        // resources, without acknowledging or touching the replacement.
        acknowledge = false;
      }
      const entry = await instance.creating.catch(() => undefined);
      instance.gateway?.close();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          entry?.fiber?.dispose(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Builtin cleanup exceeded deadline')), 5000);
          }),
        ]);
      } finally { clearTimeout(timer); }
      if (acknowledge) await this.bridge.stopped(id, activation.instanceId);
      this.loader.forget(id);
      this.instances.delete(id);
    })();
    this.stopping.set(id, stop);
    void stop.then(() => this.stopping.delete(id), () => this.stopping.delete(id));
    return stop;
  }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closing = (async () => {
      // Do not dispose the Loader tree if any native identity could not be
      // revoked: unloading its children would bypass the normal stop boundary.
      for (const id of [...this.instances.keys()].reverse()) await this.unmount(id);
      await this.loaderReady;
      await this.loaderFiber.dispose();
      this.detachStatus();
    })();
    return this.closing;
  }
}


