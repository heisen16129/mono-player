import { defineComponent, h, type Component } from 'vue';
import type { PageRegistry } from '../../ui-slots/pages';
import { declaresHomeLayout, homeLayoutAddress } from '../../ui-slots/replacementAddress';
import type { HostPackage } from '../../../plugin-host/package-management/packages';
import type { HostInstance } from '../../../plugin-host/runtime-management/background';
import type { ReplacementChoices } from '../replacementChoices';

export type InterfaceSwitchRequest = Readonly<{ pluginId: string; revision: string; slotId: string }>;

export interface ExternalPageCatalogHost {
  list(): Promise<HostPackage[]>;
  getInstances?(): readonly HostInstance[];
  subscribe(changed: () => void): () => void;
  subscribeInstances?(changed: () => void): () => void;
  report(error: unknown): void;
  choices?: ReplacementChoices;
}

/** Mounts admitted Client home views. */
export function createExternalPageCatalog(host: ExternalPageCatalogHost, root: Component,
  clientHome: (id: string) => Component | undefined, pages: PageRegistry) {
  const entries = new Map<string, { token: symbol; revision: string; title: string; moduleId: string; homeSlotId: string; activate(): void; release(): void }>();
  let selectedShell: { id: string; release: () => void } | undefined;
  function releaseShell() {
    const current = selectedShell;
    selectedShell = undefined;
    current?.release();
  }
  let active = true, generation = 0;
  async function refresh(snapshot?: HostPackage[]) {
    if (!active) return;
    const current = ++generation;
    try {
      const packages = snapshot ?? await host.list();
      if (!active || current !== generation) return;
      const wanted = new Map(packages.flatMap(item => {
        const id = item.manifest.id;
        const client = item.manifest.modules.find(module => module.runtime === 'client');
        if (!client || item.trust === 'builtin' || item.desired !== 'enabled'
            || item.dataVersion !== item.manifest.dataVersion || !item.grants.includes('runtime.ui.execute')) return [];
        const home = client.uiSlots?.find(declaresHomeLayout);
        const nativeBody = home && clientHome(id);
        return home && nativeBody ? [[id, { item, home, nativeBody, moduleId: client.id }] as const] : [];
      }));
      for (const [id, entry] of entries) {
        const item = wanted.get(id);
        if (item?.item.revision === entry.revision && item.item.manifest.name === entry.title) continue;
        entry.release(); entries.delete(id);
      }
      for (const [id, { item, home, nativeBody, moduleId }] of wanted) {
        if (entries.has(id)) continue;
        const token = Symbol(id);
        const managerProps = (nativeBody as { props?: Readonly<Record<string, unknown>> | readonly string[] }).props;
        const pluginOwnsManagerEntry = Array.isArray(managerProps) ? managerProps.includes('openManager')
          : Boolean(managerProps && Object.prototype.hasOwnProperty.call(managerProps, 'openManager'));
        const activate = () => {
          if (!active || entries.get(id)?.token !== token) return;
          const visibleRoot = defineComponent({ inheritAttrs: false, setup(_, { attrs }) {
            return () => h(root, {
              pluginId: id, expectedRevision: item.revision, nativeBody, onFailed: attrs.onFailed, pluginOwnsManagerEntry,
            });
          } });
          releaseShell();
          selectedShell = { id, release: pages.registerReplacement({ target: homeLayoutAddress, id, component: visibleRoot }) };
        };
        entries.set(id, { token, revision: item.revision, title: item.manifest.name, moduleId, homeSlotId: home.id, activate,
          release() { if (selectedShell?.id === id) releaseShell(); },
        });
      }
      if (host.choices) {
        const choice = host.choices.get(homeLayoutAddress);
        const candidate = typeof choice === 'object' ? entries.get(choice.pluginId) : undefined;
        if (typeof choice === 'object' && candidate?.homeSlotId === choice.slotId && (!choice.moduleId || candidate.moduleId === choice.moduleId)) {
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
    dispose() {
      if (!active) return;
      active = false; generation++; stop(); stopChoices?.();
      releaseShell();
      for (const entry of entries.values()) entry.release();
      entries.clear();
    },
  };
}
