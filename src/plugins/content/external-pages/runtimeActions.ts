import type { GatewaySubscription, GatewayService } from '../../../../packages/plugin-contracts/src/gateway';
import type { SlotRegistry } from '../../../../packages/plugin-contracts/src/ui-slots';
import { shallowReactive, shallowRef } from 'vue';
import type { ExternalPageCatalogHost } from './catalog';

export const PLUGIN_ACTIONS_REMOTE = 'mono.plugin-actions-host-service';

type Action = { slot: string; pluginId: string; revision: string; id: string; label: string; methodLabel?: string; methodLabelEn?: string; icon?: string; order: number };
export type BoundAction = Action & { invoke(): Promise<void> };
export const registeredPluginActions = shallowReactive(new Map<string, BoundAction & { pluginName: string }>());
export const externalPluginIcons = shallowRef<ReadonlyMap<string, string>>(new Map());
type Mounted = { action: Action; owner: symbol };
const entryKey = (slot: string, pluginId: string, id: string) => JSON.stringify([slot, pluginId, id]);
const isObject = (data: unknown): data is Record<string, unknown> => !!data && typeof data === 'object';
function isAction(data: unknown): data is Action {
  return isObject(data) && typeof data.slot === 'string' && typeof data.pluginId === 'string' && typeof data.revision === 'string'
    && typeof data.id === 'string' && typeof data.label === 'string' && Number.isSafeInteger(data.order);
}

export function bindRuntimeActions(slots: SlotRegistry, gateway: GatewayService, host: ExternalPageCatalogHost,
  components: { button: unknown; menu: unknown }) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let connection: GatewaySubscription | undefined;
  let epoch = 0;
  let publishedIcons: ReadonlyMap<string, string> | undefined;
  const registrations = new Map<string, { fingerprint: string; release(): void }>();
  const mounted = new Map<string, Mounted>();

  function forget(slot: string) {
    const previous = registrations.get(slot);
    registrations.delete(slot);
    previous?.release();
  }

  async function load() {
    const handle = connection;
    if (!handle) return;
    const version = ++epoch;
    try {
      const [response, packages] = await Promise.all([gateway.call(PLUGIN_ACTIONS_REMOTE, 'listActions', {}, { signal }), host.list()]);
      const names = new Map(packages.map(item => [item.manifest.id, item.manifest.name]));
      if (signal.aborted || version !== epoch || handle !== connection || !Array.isArray(response)) return;
      const icons = new Map<string, string>();
      for (const { trust, manifest } of packages) {
        if (trust !== 'builtin' && manifest.iconWebp) icons.set(manifest.id, manifest.iconWebp);
      }
      externalPluginIcons.value = publishedIcons = icons;
      const wanted = new Map<string, Action[]>();
      for (const action of response.filter(isAction)) {
        const group = wanted.get(action.slot) ?? [];
        if (!wanted.has(action.slot)) wanted.set(action.slot, group);
        group.push(action);
      }
      for (const [slot, current] of registrations) {
        if (JSON.stringify(wanted.get(slot)) !== current.fingerprint) forget(slot);
      }
      for (const [slot, actions] of wanted) {
        if (registrations.has(slot)) continue;
        // The existing declaration determines how to insert. Never replace a single/chain slot with a button.
        const release = slots.whenDeclared(slot, target => {
          const kind = slots.kindOf(slot);
          if (kind !== 'list' && kind !== 'keyed') return () => {};
          const cleanup: (() => void)[] = [];
          const byPackage = new Map<string, BoundAction[]>();
          try {
            for (const action of actions) {
              const key = entryKey(slot, action.pluginId, action.id);
              const owner = Symbol(key);
              mounted.set(key, { action, owner });
              cleanup.push(() => mounted.delete(key));
              const invoke = async () => {
                if (signal.aborted || connection !== handle || mounted.get(key)?.owner !== owner) return;
                await gateway.call(PLUGIN_ACTIONS_REMOTE, 'invokeAction', {
                  slot, pluginId: action.pluginId, revision: action.revision, actionId: action.id,
                }, { signal });
              };
              registeredPluginActions.set(key, { ...action, invoke, pluginName: names.get(action.pluginId) ?? action.pluginId });
              cleanup.push(() => registeredPluginActions.delete(key));
              if (kind === 'list') cleanup.push(target.register({
                kind, id: `runtime:${key}`, order: action.order, inheritSlotProps: false, component: components.button,
                bindings: { label: action.label, icon: action.icon, invoke },
              }));
              else {
                const group = byPackage.get(action.pluginId) ?? [];
                if (!byPackage.has(action.pluginId)) byPackage.set(action.pluginId, group);
                group.push({ ...action, invoke });
              }
            }
            if (kind === 'keyed') for (const [pluginId, group] of byPackage) {
              group.sort((a,b) => a.order-b.order || a.id.localeCompare(b.id));
              // Preserve any existing contribution instead of replacing a host-owned key.
              if (!slots.has(slot, pluginId)) cleanup.push(target.register({
                kind, key: pluginId, component: components.menu, bindings: { actions: group },
              }));
            }
          } catch (error) {
            cleanup.reverse().forEach(stop => stop());
            host.report(error);
            return () => {};
          }
          return () => cleanup.reverse().forEach(stop => stop());
        });
        registrations.set(slot, { fingerprint: JSON.stringify(actions), release });
      }
    } catch (error) { if (!signal.aborted && version === epoch) host.report(error); }
  }

  async function connect() {
    let changed: GatewaySubscription | undefined;
    try {
      changed = await gateway.subscribe(PLUGIN_ACTIONS_REMOTE, 'actionsChanged', () => { void load(); }, { signal });
      if (signal.aborted) return;
      connection = changed;
      await load();
      await Promise.race([changed.done, new Promise<void>(resolve => {
        if (signal.aborted) resolve();
        else signal.addEventListener('abort', () => resolve(), { once: true });
      })]);
    } catch (error) { if (!signal.aborted) host.report(error); }
    finally {
      connection = undefined;
      ++epoch;
      for (const slot of registrations.keys()) forget(slot);
      await changed?.close().catch(() => {});
      if (!signal.aborted) retry = setTimeout(() => { void connect(); }, 1000);
    }
  }

  const unsubscribe = host.subscribe(() => { void load(); });
  const unsubscribeInstances = host.subscribeInstances?.(() => { void load(); });
  void connect();
  return () => {
    lifetime.abort();
    clearTimeout(retry);
    unsubscribe();
    unsubscribeInstances?.();
    if (externalPluginIcons.value === publishedIcons) externalPluginIcons.value = new Map();
    for (const slot of registrations.keys()) forget(slot);
  };
}
