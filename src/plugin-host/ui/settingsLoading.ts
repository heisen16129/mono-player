import type { Context, Plugin } from '@deepseek-ai/cordis';
import fields from '../../../packages/plugin-contracts/src/settings-fields.json';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../../plugins/remote-client/service';
import type { PlayerSettings } from '../../types/music';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import { shallowReactive } from 'vue';

type SettingsPatch = Partial<PlayerSettings> & Record<string, unknown>;
type Listener = (namespace: string, value: SettingsPatch) => void;
const managed = Object.keys(fields).filter(namespace => !['mono.ui-language', 'mono.track-table'].includes(namespace));
// These saved namespaces predate the frontend plugins that consume them.
const owners: Record<string, string> = {
  'mono.download-service': 'mono.downloads-manager',
  'mono.local-lyrics-service': 'mono.local-lyrics-ui',
  'mono.background-media': 'mono.lyrics-page-ui',
  'mono.search-history': 'mono.discover-ui',
};

export function createSettingsLoading() {
  const groups = new Map<string, {
    load(): Promise<void>;
    update(patch: SettingsPatch): Promise<SettingsPatch>;
    whenSaved(): Promise<void>;
    value?: SettingsPatch;
  }>();
  const values = shallowReactive(new Map<string, SettingsPatch>());
  const listeners = new Set<Listener>();
  let started = false;
  function publish(namespace: string, value: SettingsPatch) {
    const group = groups.get(namespace);
    if (!group) return;
    group.value = value;
    values.set(namespace, value);
    for (const listener of listeners) listener(namespace, value);
  }
  function loadInBackground(group: {load(): Promise<void>}) {
    void group.load().catch(error => console.warn('Plugin settings load failed', error));
  }
  return {
    wrap(id: string, plugin: Plugin<void>): Plugin<void> {
      const namespaces = managed.filter(namespace => (owners[namespace] ?? namespace) === id);
      if (!namespaces.length || typeof plugin === 'function' || !('apply' in plugin)) return plugin;
      return {
        ...plugin,
        inject: Array.isArray(plugin.inject)
          ? [...new Set([...plugin.inject, 'mono.remote-client', 'mono.settings-loading'])]
          : { ...plugin.inject, 'mono.remote-client': undefined, 'mono.settings-loading': undefined },
        async apply(ctx: Context) {
          let active = true;
          let connection: Promise<RemoteNamespace<'read' | 'update', 'changed'>> | undefined;
          const refresh = new Map<string, () => Promise<void>>();
          const registered = new Map<string, NonNullable<ReturnType<typeof groups.get>>>();
          ctx.effect(() => () => {
            active = false;
            for (const [namespace, group] of registered) {
              if (groups.get(namespace) === group) {
                groups.delete(namespace);
                values.delete(namespace);
              }
            }
          });
          function connect() {
            return connection ??= (async () => {
              const client = (ctx as RemoteContext).remote;
              const remote = client['mono.settings-host-service'] ?? await client.$mount({ namespace: 'mono.settings-host-service', methods: ['read', 'update'], events: ['changed'] });
              const subscription = await remote.$subscribe('changed', event => {
                if (!active) return;
                void refresh.get((event as { namespace: string }).namespace)?.().catch(console.warn);
              });
              if (!active) await subscription.close();
              else ctx.effect(() => () => { void subscription.close().catch(console.warn); });
              void subscription.done.catch(error => { if (active) console.warn(error); });
              return remote;
            })().catch(error => { connection = undefined; throw error; });
          }
          for (const namespace of namespaces) {
            let pending: Promise<void> | undefined;
            let revision = 0;
            let writes = Promise.resolve();
            const read = async () => {
              const remote = await connect();
              if (!active) return;
              const request = ++revision;
              const value = await remote.read<SettingsPatch>({ namespace });
              if (active && request === revision) publish(namespace, value);
            };
            const group = {
              value: undefined as SettingsPatch | undefined,
              load: () => group.value ? Promise.resolve() : pending ??= read().finally(() => { pending = undefined; }),
              async whenSaved() {
                let pendingWrite: Promise<void>;
                do { pendingWrite = writes; await pendingWrite; } while (pendingWrite !== writes);
              },
              update(patch: SettingsPatch) {
                const saved = writes.then(async () => {
                  const remote = await connect();
                  if (!active) throw Error('Settings plugin has stopped');
                  const request = ++revision;
                  const value = await remote.update<SettingsPatch>({ namespace, patch }, { timeoutMs: 30000 });
                  if (active && request === revision) publish(namespace, value);
                  return value;
                });
                writes = saved.then(() => {}, () => {});
                return saved;
              },
            };
            refresh.set(namespace, () => group.value || pending ? read() : Promise.resolve());
            registered.set(namespace, group);
            groups.set(namespace, group);
          }
          await plugin.apply(ctx);
          if (started) for (const group of registered.values()) loadInBackground(group);
        },
      };
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      for (const [namespace, group] of groups) if (group.value) listener(namespace, group.value);
      return () => { listeners.delete(listener); };
    },
    async loadStartup() {
      started = true;
      const entries = [...groups];
      const results = await Promise.allSettled(entries.map(([, group]) => group.load()));
      return results.flatMap((result, index) => {
        if (result.status === 'fulfilled') return [];
        const namespace = entries[index][0];
        console.warn('Plugin settings load failed', namespace, result.reason);
        return [namespace];
      });
    },
    load(namespace: string) { return groups.get(namespace)?.load() ?? Promise.resolve(); },
    current(namespace: string) { return values.get(namespace); },
    whenSaved(namespace: string) { return groups.get(namespace)?.whenSaved() ?? Promise.resolve(); },
    async read(namespace: string) {
      const group = groups.get(namespace);
      await group?.load();
      return group?.value;
    },
    update(namespace: string, patch: SettingsPatch) {
      const group = groups.get(namespace);
      if (!group) throw Error(`Settings owner is unavailable: ${namespace}`);
      return group.update(patch);
    },
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.settings-loading': ReturnType<typeof createSettingsLoading> }
}
