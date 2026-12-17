import { authorizedReplacementAddress, homeLayoutAddress, isReplacementSlot } from '../ui-slots/replacementAddress';
import type { LayoutService } from '../../../packages/plugin-contracts/src/ui-layout';
import type { SettingsTabsService } from '../ui-settings/model';
import type { SlotContribution, SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import type { HostPackage } from '../../plugin-host/package-management/packages';
import type { ExternalPageCatalogHost } from './external-pages/catalog';

interface PageReplacementHost {
  owner(target: string): object | undefined;
  subscribe(changed: () => void): () => void;
  register(target: string, item: HostPackage): () => void;
  registerPage?(key: string): () => void;
}

const tabSlots = new Set(['settings.tab', 'settings.lyrics.style.tab']);

export function createPackageSlotCatalog(slots: SlotRegistry, host: ExternalPageCatalogHost, component: unknown, tabSlot?: { name: string; tabs: SettingsTabsService }, navigation?: { layout: LayoutService; pageDialog?: unknown; menuEntry?: unknown }, pageHost?: PageReplacementHost) {
  const active = new Map<string, { fingerprint: string; owner?: object; release: () => void }>();
  let generation = 0;
  let disposed = false;
  let packageRequest: ReturnType<typeof host.list> | undefined;
  let needsBackground = false;

  async function refresh() {
    const request = ++generation;
    try {
      const pending = packageRequest ??= host.list();
      const packages = await pending.catch(error => {
        if (packageRequest === pending) packageRequest = undefined;
        throw error;
      });
      if (disposed || request !== generation) return;
      needsBackground = packages.some(item => item.desired === 'enabled' &&
        item.manifest.modules.some(module => module.uiSlots?.some(spec => spec.requiresBackground)));
      const instances = needsBackground && host.listInstances ? await host.listInstances().catch(error => { host.report(error); return []; }) : [];
      if (disposed || request !== generation) return;
      const wanted = new Map(packages.filter(item => item.trust !== 'builtin' && item.desired === 'enabled'
        && item.dataVersion === item.manifest.dataVersion).flatMap(item =>
        item.manifest.modules.flatMap(module => (module.uiSlots ?? []).filter(spec => !spec.requiresBackground || instances.some(instance =>
          instance.pluginId === item.manifest.id && instance.revision === item.revision
          && instance.hostOwned && instance.state === 'running')).filter(spec => tabSlot ? spec.slot === tabSlot.name : !tabSlots.has(spec.slot)).map(spec =>
          [`${item.manifest.id}:${module.id}:${spec.id}` as string, { item, spec, moduleId: module.id }] as const))));
      const byTarget = new Map<string, { id: string; owner: object }[]>();
      for (const [id, { item, spec }] of wanted) {
        const target = authorizedReplacementAddress(spec, item.grants);
        if (!target
          || !item.manifest.modules.some(module => module.runtime === 'isolated-web' && module.uiSlots?.includes(spec))) continue;
        const owner = pageHost?.owner(target);
        if (!owner) continue;
        const candidates = byTarget.get(target) ?? [];
        candidates.push({ id, owner });
        byTarget.set(target, candidates);
      }
      // Preserve an active authorized replacement if an externally-enabled package competes for its target.
      // If startup has multiple candidates and nobody owns the target yet, keep the original.
      const eligible = new Map<string, { owner: object; target: string }>();
      for (const [target, candidates] of byTarget) {
        const current = candidates.find(candidate => active.get(candidate.id)?.owner === candidate.owner);
        const preference = host.choices?.get(target);
        const choice = preference === undefined
          ? current ?? (candidates.length === 1 ? candidates[0] : undefined)
          : preference === 'mono' ? undefined : candidates.find(candidate => {
            const entry = wanted.get(candidate.id);
            return entry?.item.manifest.id === preference.pluginId && entry.spec.id === preference.slotId
              && (preference.moduleId === undefined || entry.moduleId === preference.moduleId);
          });
        if (choice) eligible.set(choice.id, { owner: choice.owner, target });
      }
      for (const [id, entry] of active) {
        const next = wanted.get(id);
        if (next && JSON.stringify([next.item.revision, next.item.grants]) === entry.fingerprint
          && (!isReplacementSlot(next.spec.slot) || (entry.owner && eligible.get(id)?.owner === entry.owner))) continue;
        entry.release();
        active.delete(id);
      }
      for (const [id, { item, spec }] of wanted) {
        if (active.has(id)) continue;
        if (isReplacementSlot(spec.slot)) {
          const target = eligible.get(id);
          if (!target || !pageHost) continue;
          const release = pageHost.register(target.target, item);
          active.set(id, { fingerprint: JSON.stringify([item.revision, item.grants]), owner: target.owner, release });
          continue;
        }
        if (spec.slot === 'startup.page' || spec.slot === homeLayoutAddress) continue;
        if (spec.view === 'page-dialog' && !navigation?.pageDialog) continue;
        const menuEntry = spec.slot === 'mono.navigation-menu' && spec.view === 'page';
        if (menuEntry && !navigation?.menuEntry) continue;
        const base = menuEntry ? { component: navigation!.menuEntry, bindings: { pluginId: item.manifest.id, label: spec.label, iconWebp: item.manifest.iconWebp } } : spec.view === 'page-dialog' ? { component: navigation!.pageDialog, inheritSlotProps: false, bindings: {
          pluginId: item.manifest.id, expectedRevision: item.revision, label: spec.label, icon: spec.icon,
        } } : { component, bindings: { item, spec } };
        let contribution: SlotContribution;
        switch (spec.kind) {
          case 'single': contribution = { ...base, kind: 'single', priority: -1 }; break;
          case 'keyed': contribution = { ...base, kind: 'keyed', key: spec.slot === 'main.page' ? `package:${item.manifest.id}` : spec.slot === 'audio-effects.panels' ? item.manifest.id : `package:${id}${spec.key ? `:${spec.key}` : ''}` }; break;
          case 'chain': contribution = { ...base, kind: 'chain', priority: -1, select: () => ({}) }; break;
          case 'list': contribution = { ...base, kind: 'list', id, order: spec.order }; break;
        }
        const release = slots.whenDeclared(spec.slot, target => {
          try {
            if (slots.kindOf(spec.slot) !== spec.kind) throw new Error('Slot kind does not match declaration');
            const remove = target.register(contribution);
            if (contribution.kind !== 'keyed') return remove;
            const key = contribution.key;
            if (spec.slot === 'main.page') {
              try {
                const unregisterPage = pageHost?.registerPage?.(key);
                return () => {
                  if (navigation?.layout.getSnapshot().panelId === key) navigation.layout.selectPanel(null);
                  unregisterPage?.();
                  remove();
                };
              } catch (error) { remove(); throw error; }
            }
            if (!tabSlot) return remove;
            try {
              const removeTab = tabSlot.tabs.register({ id: contribution.key, label: spec.label,
                englishLabel: spec.label, rendererIds: spec.rendererIds, configFields: spec.view === 'config' && spec.rendererIds ? spec.fields : undefined, order: spec.order ?? 100 });
              return () => { removeTab(); remove(); };
            } catch (error) {
              remove();
              throw error;
            }
          } catch (cause) {
            console.warn('Plugin slot contribution could not register', id, spec.slot, cause);
            return () => {};
          }
        });
        active.set(id, { fingerprint: JSON.stringify([item.revision, item.grants]), release });
      }
    } catch (error) { if (!disposed && request === generation) host.report(error); }
  }

  const unsubscribe = host.subscribe(() => {
    packageRequest = undefined;
    void refresh();
  });
  const unsubscribeTargets = pageHost?.subscribe(() => { void refresh(); });
  const unsubscribeChoices = pageHost && host.choices?.subscribe(() => { void refresh(); });
  const unsubscribeInstances = host.subscribeInstances?.(() => {
    // A pending catalog read will query the instances once the packages arrive.
    if (needsBackground) void refresh();
  });
  void refresh();
  return () => {
    disposed = true;
    unsubscribe();
    unsubscribeInstances?.();
    unsubscribeTargets?.();
    unsubscribeChoices?.();
    for (const entry of active.values()) entry.release();
    active.clear();
  };
}

