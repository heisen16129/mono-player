import type { SlotRegistry } from '../../../../packages/plugin-contracts/src/ui-slots';
import type { LayoutService } from '../../../../packages/plugin-contracts/src/ui-layout';
import type { HostPackage } from '../../../plugin-host/package-management/packages';
import type { HostInstance } from '../../../plugin-host/runtime-management/background';

export interface ExternalPageCatalogHost {
  list(): Promise<HostPackage[]>;
  listInstances?(): Promise<HostInstance[]>;
  subscribe(changed: () => void): () => void;
  subscribeInstances?(changed: () => void): () => void;
  report(error: unknown): void;
}

/** Adapts isolated packages; package code never enters the host's JS context. */
export function createExternalPageCatalog(slots: SlotRegistry, layout: LayoutService,
  host: ExternalPageCatalogHost, components: { page: unknown; root?: unknown }) {
  const entries = new Map<string, { revision: string; title: string; release(): void }>();
  let rootOwner: string | undefined;
  let releaseRoot: (() => void) | undefined;
  let rootEpoch = 0;
  function restoreInterface() {
    rootEpoch++;
    const release = releaseRoot;
    releaseRoot = undefined;
    rootOwner = undefined;
    release?.();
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
        return !pages[0]?.uiSlots?.some(spec => spec.slot === 'library.page-replacement')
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
        const useAsInterface = () => {
          if (!active || entries.get(id)?.revision !== item.revision || !components.root) return;
          restoreInterface();
          const epoch = ++rootEpoch;
          const restoreCurrentInterface = () => { if (epoch === rootEpoch) restoreInterface(); };
          rootOwner = id;
          releaseRoot = slots.register('root', {
            kind: 'single', priority: 100, component: components.root,
            bindings: { pluginId: id, expectedRevision: item.revision, restoreInterface: restoreCurrentInterface, externalInterface: true },
          });
        };
        const bindings = Object.freeze({
          pluginId: id, expectedRevision: item.revision, title: item.manifest.name, panelId, layout,
          ...(item.manifest.modules.length === 1 ? { useAsInterface } : {}),
        });
        const page = slots.whenDeclared('main.page', target => target.register({
          kind: 'keyed', key: panelId, component: components.page, bindings,
        }));
        entries.set(id, { revision: item.revision, title: item.manifest.name, release() { if (rootOwner === id) restoreInterface(); page(); } });
      }
    } catch (error) { if (active && current === generation) host.report(error); }
  }
  const stop = host.subscribe(() => { void refresh(); });
  void refresh();
  return {
    refresh,
    dispose() {
      if (!active) return;
      active = false; generation++; stop();
      restoreInterface();
      for (const entry of entries.values()) entry.release();
      entries.clear();
    },
  };
}
