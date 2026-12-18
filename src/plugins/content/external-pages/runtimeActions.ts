import type { GatewayHandle, GatewayService } from '../../../../packages/plugin-contracts/src/gateway';
import type { SlotRegistry } from '../../../../packages/plugin-contracts/src/ui-slots';
import { computed } from 'vue';
import type { ExternalPageCatalogHost } from './catalog';
import type { createPackagePageDialogService } from './pageDialogService';

export const PLUGIN_ACTIONS_REMOTE = 'mono.plugin-actions-host-service';
export const PAGE_DIALOG_REMOTE = 'mono.page-dialog-host-service';

type Action = { slot: string; pluginId: string; revision: string; id: string; label: string; icon?: string; order: number };
export type BoundAction = Action & { invoke(): Promise<void> };
type Mounted = { action: Action; owner: symbol };
const entryKey = (slot: string, pluginId: string, id: string) => JSON.stringify([slot, pluginId, id]);
const isObject = (data: unknown): data is Record<string, unknown> => !!data && typeof data === 'object';
function isAction(data: unknown): data is Action {
  return isObject(data) && typeof data.slot === 'string' && typeof data.pluginId === 'string' && typeof data.revision === 'string'
    && typeof data.id === 'string' && typeof data.label === 'string' && Number.isSafeInteger(data.order);
}

export function bindRuntimeActions(slots: SlotRegistry, gateway: GatewayService, host: ExternalPageCatalogHost,
  dialog: ReturnType<typeof createPackagePageDialogService>, components: { button: unknown; menu: unknown }) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let connection: GatewayHandle | undefined;
  let epoch = 0;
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
      const response = await handle.call('listActions', {}, { signal });
      if (signal.aborted || version !== epoch || handle !== connection || !Array.isArray(response)) return;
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
              cleanup.push(() => { mounted.delete(key); void dialog.closePageDialog(owner); });
              const invoke = async () => {
                if (signal.aborted || connection !== handle || mounted.get(key)?.owner !== owner) return;
                await handle.call('invokeAction', {
                  slot, pluginId: action.pluginId, revision: action.revision, actionId: action.id,
                }, { signal });
              };
              if (kind === 'list') cleanup.push(target.register({
                kind, id: `runtime:${key}`, order: action.order, inheritSlotProps: false, component: components.button,
                bindings: { label: action.label, icon: action.icon, invoke,
                  expanded: computed(() => dialog.active.value?.owner === owner), closing: dialog.closing },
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

  async function open(data: unknown) {
    if (signal.aborted || !isObject(data)) return;
    const { slot, pluginId, revision, actionId, pageId } = data;
    if (typeof slot !== 'string' || typeof pluginId !== 'string' || typeof revision !== 'string'
      || typeof actionId !== 'string' || typeof pageId !== 'string') return;
    const key = entryKey(slot, pluginId, actionId);
    const entry = mounted.get(key);
    if (!entry || entry.action.revision !== revision) return;
    try {
      const installed = (await host.list()).find(item => item.manifest.id === pluginId && item.revision === revision
        && item.desired === 'enabled' && item.dataVersion === item.manifest.dataVersion);
      const pages = installed?.manifest.modules.filter(module => module.runtime === 'isolated-web');
      if (signal.aborted || mounted.get(key) !== entry || pages?.length !== 1 || pages[0].id !== pageId) return;
      dialog.openPageDialog({ owner: entry.owner, pluginId, expectedRevision: revision, label: entry.action.label });
    } catch (error) { if (!signal.aborted) host.report(error); }
  }

  async function connect() {
    const handles: GatewayHandle[] = [];
    try {
      const actions = await gateway.resolve(PLUGIN_ACTIONS_REMOTE, { signal });
      handles.push(actions);
      const pages = await gateway.resolve(PAGE_DIALOG_REMOTE, { signal });
      handles.push(pages);
      const changed = await actions.subscribe('actionsChanged', () => { void load(); }, { signal });
      const requested = await pages.subscribe('pageDialogRequested', open, { signal });
      if (signal.aborted) return;
      connection = actions;
      await load();
      await Promise.race([changed.done, requested.done, new Promise<void>(resolve => {
        if (signal.aborted) resolve();
        else signal.addEventListener('abort', () => resolve(), { once: true });
      })]);
    } catch (error) { if (!signal.aborted) host.report(error); }
    finally {
      connection = undefined;
      ++epoch;
      for (const slot of registrations.keys()) forget(slot);
      await Promise.allSettled(handles.map(handle => handle.close()));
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
    for (const slot of registrations.keys()) forget(slot);
  };
}
