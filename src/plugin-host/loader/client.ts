import { registerFrontendShortcut } from '../ui/shortcutActions';
import type { RemoteMethodContract } from '../../../packages/plugin-contracts/src/remote-export';
import type { ClientHomepageActions } from '../../../packages/plugin-contracts/src/client-homepage';
import type {} from '../../plugins/content';
import { toggleClientHomepage } from '../ui/homepageControl';
import * as cordis from '@deepseek-ai/cordis';
import * as vue from 'vue';
import cordisPackage from '@deepseek-ai/cordis/package.json';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { PluginManifest, TrustedUIBuild } from '../../../packages/plugin-contracts/src';
import type { HostClient } from '../../platform/host/types';
import type { HostPackage } from '../package-management/packages';
import { registerPluginStyles } from '../ui/styles';
import type { Activation } from './types';

export interface ClientAdmission {
  pluginId: string;
  moduleId: string;
  instanceId: string;
  packageRevision: string;
  installOrder?: number;
  runtime: 'client';
  trust: 'untrusted' | 'trusted-external';
  manifest: PluginManifest;
  build: TrustedUIBuild;
}

const shared = Object.freeze({
  vue, '@deepseek-ai/cordis': cordis,
  versions: Object.freeze({ vue: vue.version, '@deepseek-ai/cordis': cordisPackage.version }),
});

const execute = 'runtime.ui.execute';
export function clientModule(item: HostPackage) {
  if (item.trust === 'builtin' || item.manifest.id.startsWith('mono.') || item.desired !== 'enabled' ||
      item.dataVersion !== item.manifest.dataVersion || !item.grants.includes(execute)) return;
  return item.manifest.modules.find(module => module.runtime === 'client');
}

export async function loadAdmittedClient(
  host: Pick<HostClient, 'admitClient' | 'readClientResource' | 'stop' | 'stopped'>,
  item: HostPackage, shouldLoad = () => true,
): Promise<{ activation: Activation; plugin: Plugin<void> } | undefined> {
  const module = clientModule(item);
  if (!module || !host.admitClient || !host.readClientResource || !shouldLoad()) return;
  const admitted = await host.admitClient(item.manifest.id, module.id, item.revision);
  try {
    const actual = admitted.manifest.modules.find(entry => entry.id === module.id);
    if (admitted.pluginId !== item.manifest.id || admitted.manifest.id !== admitted.pluginId ||
        admitted.packageRevision !== item.revision || admitted.moduleId !== module.id ||
        admitted.runtime !== 'client' || actual?.runtime !== 'client' || actual.entry !== admitted.build.entry ||
        admitted.build.format !== 'mono-ui-factory-v1' || admitted.build.entry !== 'ui.mjs' ||
        Object.entries(shared.versions).some(([name, version]) =>
          admitted.build.sharedDependencies[name as keyof typeof shared.versions] !== version)) {
      throw new Error('Client admission or shared runtime version mismatch');
    }
    const decode = new TextDecoder('utf-8', { fatal: true });
    const read = async (name: string) => {
      const bytes = await host.readClientResource!(admitted, name);
      return decode.decode(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
    };
    const css = admitted.build.styles.length ? await read(admitted.build.styles[0]) : '';
    // Read the executable entry last, so that revocation during another resource read fails closed.
    const entry = await read(admitted.build.entry);
    if (!shouldLoad()) throw new Error('Client activation was cancelled');
    const url = URL.createObjectURL(new Blob([entry], { type: 'text/javascript' }));
    let factory: { instantiate?: (shared: unknown) => {
      apply?: (ctx: Context, homepage: ClientHomepageActions) => unknown;
      inject?: string[];
      shortcuts?: Record<string, Record<string, Partial<RemoteMethodContract>>>;
    } };
    try { factory = await import(/* @vite-ignore */ url); }
    finally { URL.revokeObjectURL(url); }
    if (typeof factory.instantiate !== 'function') throw new Error('Missing Client factory');
    if (!shouldLoad()) throw new Error('Client activation was cancelled');
    const exports = factory.instantiate(shared);
    if (typeof exports.apply !== 'function') throw new Error('Client module needs an apply(ctx) export');
    const apply = exports.apply;
    const required = new Set((actual.requires ?? []).filter(dep => !dep.optional).map(dep => dep.serviceId));
    if (exports.inject !== undefined && (!Array.isArray(exports.inject) ||
        exports.inject.length !== required.size || new Set(exports.inject).size !== required.size ||
        exports.inject.some(id => !required.has(id)))) throw new Error('Client inject must match required manifest services');
    const provides = new Set(actual.provides?.map(service => service.serviceId) ?? []);
    const plugin: Plugin<void> = {
      name: admitted.pluginId,
      inject: [...required],
      provide: [...provides],
      async apply(ctx) {
        if (css) registerPluginStyles(ctx, [{ css, order: 100 }]);
        const provide = ctx.provide.bind(ctx);
        // This catches contract mistakes. Main-context execution is explicitly trusted, not a sandbox.
        const scoped = new Proxy(ctx, {
          get(target, key, receiver) {
            if (key !== 'provide') return Reflect.get(target, key, receiver);
            return (id: string, value: unknown) => {
              if (!provides.has(id)) throw new Error('Client tried to provide an undeclared service');
              return provide(id, value);
            };
          },
        });
        let active = true;
        ctx.effect(() => () => { active = false; });
        await apply(scoped, {
          async toggle(slotId) {
            if (!required.has('mono.content.homepage') || !ctx.get('mono.content.homepage')) {
              throw Error('Client homepage actions are unavailable');
            }
            await toggleClientHomepage({ pluginId: admitted.pluginId, revision: admitted.packageRevision, slotId }, () => active);
          },
        });
        for (const [serviceId, methods] of Object.entries(exports.shortcuts ?? {})) {
          if (!provides.has(serviceId)) throw Error('Shortcut service is not declared by this Client');
          // The Client has provided its services, but its fiber is still applying.
          const service = ctx.get(serviceId, false);
          for (const [method, contract] of Object.entries(methods)) {
            if (!contract.shortcut) continue;
            if (!service || !Object.hasOwn(service, method) || typeof service[method] !== 'function') {
              throw Error('Shortcut method is not implemented by this Client');
            }
            const invoke = service[method].bind(service);
            const shortcut = contract.shortcut;
            ctx.effect(() => registerFrontendShortcut(ctx, {
              pluginId: admitted.pluginId, pluginName: admitted.manifest.name,
              serviceId, method, contract: { ...contract, shortcut }, invoke,
            }));
          }
        }
      },
    };
    return {
      activation: {
        manifest: { ...admitted.manifest, modules: [actual] },
        instanceId: admitted.instanceId,
        packageRevision: admitted.packageRevision,
        installOrder: admitted.installOrder,
        entryId: 'include:' + admitted.pluginId,
      },
      plugin,
    };
  } catch (error) {
    await host.stop(admitted.pluginId, admitted.instanceId).then(() => host.stopped(admitted.pluginId, admitted.instanceId))
      .catch(cleanup => console.warn('Client admission cleanup failed', cleanup));
    throw error;
  }
}
