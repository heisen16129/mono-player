import type { Context } from '@deepseek-ai/cordis';
import { clientModule, loadAdmittedClient } from './client';
import { beforeClientUpdate, finishClientUpdate } from './clientUpdateHandoffs';
import type { BuiltinRuntime } from './runtime';
import type { HostPackage } from '../package-management/packages';
import type { HostClient } from '../../platform/host/types';
import type {} from '../../plugins/plugin-manager-ui/events';
import type { HomepageChoice } from '../ui/homepageStartup';
import { declaresHomeLayout } from '../../plugins/ui-slots/replacementAddress';

type ClientHost = Pick<HostClient, 'admitClient' | 'readClientResource' | 'stop' | 'stopped'>;

export function createClientPackages(ctx: Context, runtime: BuiltinRuntime, host: ClientHost, listPackages: () => Promise<HostPackage[]>) {
  const mounted = new Map<string, { revision: string; module: NonNullable<ReturnType<typeof clientModule>> }>();
  const retiring = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();
  let closed = false;
  let started = false;
  let paused = false;
  let disposePromise: Promise<void> | undefined;
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }
  const enabled = (items: HostPackage[]) => items.filter(item => !retiring.has(item.manifest.id) && clientModule(item));
  async function retire(id: string, visiting = new Set<string>()) {
    const current = mounted.get(id);
    if (!current || visiting.has(id)) return;
    visiting.add(id);
    const exports = new Set(current.module.provides?.map(service => service.serviceId));
    // Re-admit dependents before they can bind a replacement with a different version.
    for (const [dependent, active] of [...mounted]) {
      if (dependent !== id && active.module.requires?.some(dep => !dep.optional && exports.has(dep.serviceId))) {
        await retire(dependent, visiting);
      }
    }
    await runtime.unmount(id);
    mounted.delete(id);
  }

  async function mount(item: HostPackage, shouldLoad: () => boolean) {
    const id = item.manifest.id;
    const module = clientModule(item)!;
    try {
      const activation = await loadAdmittedClient(host, item, shouldLoad);
      if (!activation) return false;
      if (!shouldLoad()) {
        const instance = activation.activation.instanceId;
        await host.stop(id, instance);
        await host.stopped(id, instance);
        return false;
      }
      await runtime.mountClient(activation.activation, activation.plugin);
      mounted.set(id, { revision: item.revision, module });
      finishClientUpdate(id, item.revision, true);
      return true;
    } catch (error) {
      finishClientUpdate(id, item.revision);
      console.warn('Client module did not start', id, error);
      return false;
    }
  }

  /** Load only the selected homepage and its mandatory Client dependency chain ahead of the normal queue. */
  function prepareHomepage(choice: HomepageChoice, signal: AbortSignal): Promise<HostPackage[] | undefined> {
    if (started || closed || !host.admitClient || !host.readClientResource) return Promise.resolve(undefined);
    return enqueue(async () => {
      if (signal.aborted || closed) return;
      const packages = await listPackages();
      if (signal.aborted || closed) return;
      const items = enabled(packages);
      const item = items.find(row => row.manifest.id === choice.pluginId);
      const module = item && clientModule(item);
      if (!item || !module || (choice.moduleId && module.id !== choice.moduleId)
          || !module.uiSlots?.some(slot => slot.id === choice.slotId && declaresHomeLayout(slot))) return;
      const providers = new Map(items.flatMap(row => (clientModule(row)?.provides ?? [])
        .map(service => [service.serviceId, row] as const)));
      async function load(row: HostPackage, visiting: Set<string>): Promise<boolean> {
        const id = row.manifest.id;
        if (mounted.has(id)) return true;
        if (visiting.has(id) || signal.aborted || closed || paused || retiring.has(id)) return false;
        visiting.add(id);
        try {
          for (const dependency of clientModule(row)!.requires ?? []) {
            if (dependency.optional) continue;
            const provider = providers.get(dependency.serviceId);
            if (provider && !await load(provider, visiting)) return false;
            if (!ctx.get(dependency.serviceId)) return false;
          }
          return await mount(row, () => !signal.aborted && !closed && !paused && !retiring.has(id));
        } finally {
          visiting.delete(id);
        }
      }
      if (await load(item, new Set()) && !signal.aborted) return packages;
    });
  }

  function refresh() {
    started = true;
    if (closed || paused || !host.admitClient || !host.readClientResource) return Promise.resolve();
    return enqueue(async () => {
      if (closed || paused) return;
      const items = enabled(await listPackages());
      const candidates = new Map(items.map(item => [item.manifest.id, item]));
      for (const [id, current] of [...mounted].reverse()) {
        if (candidates.get(id)?.revision !== current.revision) await retire(id);
      }
      // A Client dependency must be mounted first. Cordis owns provider loss and restart.
      const isStartup = (item: HostPackage) => clientModule(item)?.uiSlots?.some(slot => slot.slot === 'startup.page') ?? false;
      const pending = items.filter(item => !mounted.has(item.manifest.id))
        .sort((left, right) => Number(isStartup(right)) - Number(isStartup(left)));
      const providers = new Map(items.flatMap(item => (clientModule(item)?.provides ?? [])
        .map(service => [service.serviceId, item.manifest.id] as const)));
      let advanced = true;
      while (advanced && pending.length && !closed && !paused) {
        advanced = false;
        for (const item of [...pending]) {
          const id = item.manifest.id;
          const module = clientModule(item)!;
          if ((module.requires ?? []).some(dep => !dep.optional &&
              (providers.has(dep.serviceId) && !mounted.has(providers.get(dep.serviceId)!) || !ctx.get(dep.serviceId)))) continue;
          pending.splice(pending.indexOf(item), 1);
          advanced = true;
          await mount(item, () => !closed && !paused && !retiring.has(id));
        }
      }
      if (pending.length && !closed) console.warn('Client modules are waiting for required services', pending.map(item => item.manifest.id));
    });
  }

  async function mutate<T>(item: HostPackage, action: () => Promise<T>, replacementRevision?: string): Promise<T> {
    if (item.trust === 'builtin' || !item.manifest.modules.some(module => module.runtime === 'client')) return action();
    const id = item.manifest.id;
    if (retiring.has(id)) throw new Error('Client package is already changing');
    retiring.add(id);
    try {
      return await enqueue(async () => {
        const saved = replacementRevision
          ? beforeClientUpdate(id, item.revision, replacementRevision)
          : (finishClientUpdate(id), undefined);
        try { await retire(id); return await action(); }
        catch (error) { saved?.finish(false); throw error; }
      });
    } finally {
      retiring.delete(id);
      void refresh().catch(error => console.warn('Could not refresh Client packages', error));
    }
  }

  const stop = ctx.on('mono/plugins/catalog-changed', () => {
    if (!started) return;
    void refresh().catch(error => console.warn('Could not refresh Client packages', error));
  }, { global: true });
  return {
    refresh,
    prepareHomepage,
    mutate,
    async aroundBuiltinReload<T>(reload: () => Promise<T>): Promise<T> {
      paused = true;
      try {
        await enqueue(async () => {
          for (const id of [...mounted.keys()].reverse()) await retire(id);
        });
        return await reload();
      } finally {
        paused = false;
        void refresh().catch(error => console.warn('Could not reload Client packages', error));
      }
    },
    dispose() {
      if (disposePromise) return disposePromise;
      closed = true;
      stop();
      disposePromise = enqueue(async () => {
        for (const id of [...mounted.keys()].reverse()) await retire(id);
      });
      return disposePromise;
    },
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.client-packages.control': Pick<ReturnType<typeof createClientPackages>, 'mutate'>;
  }
}
