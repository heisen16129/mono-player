import type { SlotRegistry } from '../../../../packages/plugin-contracts/src/ui-slots';
import type { LayoutService } from '../../../../packages/plugin-contracts/src/ui-layout';
import { defineComponent, h, type Component } from 'vue';
import type { PageRegistry } from '../../ui-slots/pages';
import { declaresHomeLayout, isReplacementSlot, homeLayoutAddress } from '../../ui-slots/replacementAddress';
import type { HostPackage } from '../../../plugin-host/package-management/packages';
import type { HostInstance } from '../../../plugin-host/runtime-management/background';
import type { ReplacementChoices } from '../replacementChoices';
import { PLUGIN_MANAGER_PAGE_SERVICE } from '../../plugin-manager-ui/services/pageService';
import { usesRuntimePageDialog } from '../../plugin-manager-ui/utils/pluginPages';

export type InterfaceSwitchRequest = Readonly<{ pluginId: string; revision: string; slotId: string }>;

export interface ExternalPageCatalogHost {
  list(): Promise<HostPackage[]>;
  getInstances?(): readonly HostInstance[];
  subscribe(changed: () => void): () => void;
  subscribeInstances?(changed: () => void): () => void;
  report(error: unknown): void;
  choices?: ReplacementChoices;
}

/** Adapts isolated packages; package code never enters the host's JS context. */
export function createExternalPageCatalog(slots: SlotRegistry, layout: LayoutService,
  host: ExternalPageCatalogHost, components: { page: unknown; root?: Component; shellAction?: Component }, registerPage?: (key: string) => () => void, pages?: PageRegistry) {
  const entries = new Map<string, { token: symbol; revision: string; title: string; homeSlotId?: string; activate?: (prepare?: () => Promise<void>) => void; selectHome?: () => void; release(): void }>();
  let selectedShell: { id: string; release: () => void } | undefined;
  function releaseShell() {
    const current = selectedShell;
    selectedShell = undefined;
    current?.release();
  }
  let active = true, generation = 0;
  async function refresh() {
    if (!active) return;
    const current = ++generation;
    try {
      const packages = await host.list();
      if (!active || current !== generation) return;
      const eligible = packages.filter(item => {
        const pages = item.manifest.modules.filter(module => module.runtime === 'isolated-web');
        return (Boolean(pages[0]?.uiSlots?.length) || !usesRuntimePageDialog(item.manifest))
          && !pages[0]?.uiSlots?.some(spec => isReplacementSlot(spec.slot))
          && !item.manifest.languagePack && item.trust !== 'builtin' && item.desired === 'enabled'
          && item.dataVersion === item.manifest.dataVersion && pages.length === 1
          && !pages[0].desktopCard && !pages[0].lyricsRenderer && !pages[0].desktopWallpaper
          && !pages[0].uiSlots?.some(spec => (spec.slot === 'startup.page' || spec.view === 'page-dialog' || (spec.slot === 'main.page' && spec.kind === 'keyed' && spec.view === 'page')));
      });
      const wanted = new Map(eligible.map(item => [item.manifest.id, item]));
      for (const [id, entry] of entries) {
        const item = wanted.get(id);
        if (item?.revision === entry.revision && item.manifest.name === entry.title) continue;
        entry.release(); entries.delete(id);
      }
      for (const [id, item] of wanted) {
        if (entries.has(id)) continue;
        const panelId = `package:${id}`;
        const token = Symbol(id);
        const pageModule = item.manifest.modules.find(module => module.runtime === 'isolated-web')!;
        const homeSpec = pages && components.root && item.manifest.modules.every(module =>
          module.runtime === 'isolated-web' || module.runtime === 'node')
          ? pageModule.uiSlots?.find(declaresHomeLayout) : undefined;
        const activate = (prepare?: () => Promise<void>) => {
          const root = components.root;
          if (!active || entries.get(id)?.token !== token || !homeSpec || !root || !pages) {
            throw new Error('插件版本或状态已变更，请刷新后重新打开。');
          }
          // Capture the handoff before unmounting the manager that owns the preview.
          // Run it only after successful registration; the replacement owns the wait.
          let handoff: Promise<void> | undefined;
          const visibleRoot = defineComponent({ inheritAttrs: false, setup(_, { attrs }) {
            return () => h(root, {
              pluginId: id, expectedRevision: item.revision, handoff, onFailed: attrs.onFailed,
              pluginOwnsManagerEntry: item.manifest.permissions?.includes('services.call') &&
                pageModule.requires?.some(service => service.serviceId === PLUGIN_MANAGER_PAGE_SERVICE),
            });
          } });
          releaseShell();
          selectedShell = { id, release: pages.registerReplacement({ target: homeLayoutAddress, id, component: visibleRoot }) };
          if (prepare) {
            try { handoff = Promise.resolve(prepare()); }
            catch (error) { handoff = Promise.reject(error); }
            // The root may already have been released by a catalog revision change.
            void handoff.catch(() => {});
          }

        };
        const useAsInterface = (prepare?: () => Promise<void>) => {
          if (!active || entries.get(id)?.token !== token || !homeSpec) throw new Error('插件版本或状态已变更，请刷新后重新打开。');
          host.choices?.set(homeLayoutAddress, { pluginId: id, slotId: homeSpec.id });
          activate(prepare);
        };
        const bindings = Object.freeze({
          pluginId: id, expectedRevision: item.revision, title: item.manifest.name, panelId, layout,
          ...(homeSpec ? { useAsInterface } : { homeLayoutUnavailable: true }),
        });
        const page = slots.whenDeclared('main.page', target => {
          const release = target.register({ kind: 'keyed', key: panelId, component: components.page, bindings });
          try {
            const unregister = registerPage?.(panelId);
            return () => { unregister?.(); release(); };
          } catch (error) { release(); throw error; }
        });
        const shellAction = homeSpec && components.shellAction;
        const releaseAction = shellAction ? slots.whenDeclared('plugins.shell-action', target => target.register({
          kind: 'keyed', key: id, component: shellAction, bindings: { useAsInterface },
        })) : undefined;
        entries.set(id, { token, revision: item.revision, title: item.manifest.name, homeSlotId: homeSpec?.id, activate: homeSpec ? activate : undefined, selectHome: homeSpec ? useAsInterface : undefined, release() {
          if (selectedShell?.id === id) releaseShell();
          releaseAction?.();
          page();
        } });
      }
      if (host.choices) {
        const choice = host.choices.get(homeLayoutAddress);
        const candidate = typeof choice === 'object' ? entries.get(choice.pluginId) : undefined;
        if (typeof choice === 'object' && candidate?.homeSlotId === choice.slotId) {
          if (selectedShell?.id !== choice.pluginId) candidate.activate?.();
        } else {
          releaseShell();
        }
      }
    } catch (error) { if (active && current === generation) host.report(error); }
  }
  const stop = host.subscribe(() => { void refresh(); });
  const stopChoices = host.choices?.subscribe(() => { void refresh(); });
  void refresh();
  return {
    refresh,
    async switchInterface(request: InterfaceSwitchRequest) {
      await refresh();
      const entry = entries.get(request.pluginId);
      if (!active || entry?.revision !== request.revision || entry.homeSlotId !== request.slotId || !entry.selectHome) {
        throw new Error('插件版本或主页声明已变更，请重新打开菜单。');
      }
      if (selectedShell?.id !== request.pluginId) entry.selectHome();
    },
    restoreDefaultInterface(expectedPluginId: string) {
      if (!active || !host.choices) return false;
      const current = host.choices.get(homeLayoutAddress);
      if (typeof current !== 'object' || current.pluginId !== expectedPluginId) return false;
      host.choices.set(homeLayoutAddress, 'mono');
      releaseShell();
      return true;
    },
    dispose() {
      if (!active) return;
      active = false; generation++; stop(); stopChoices?.();
      releaseShell();
      for (const entry of entries.values()) entry.release();
      entries.clear();
    },
  };
}
