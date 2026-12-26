import { homeLayoutAddress } from '../ui-slots/replacementAddress';

export type ReplacementChoice = 'mono' | { pluginId: string; slotId: string; moduleId?: string };
type PluginHomepage = Exclude<ReplacementChoice, 'mono'>;
export type HomepageState = { revision: number; current: PluginHomepage | null; previous: PluginHomepage | null };

const key = 'mono.ui.replacement-choices';
const previousHomepage = homeLayoutAddress + '.previous';

function decode(value: unknown): PluginHomepage | null {
  const target = value as Partial<PluginHomepage> | null;
  if (typeof target?.pluginId !== 'string' || typeof target.slotId !== 'string') return null;
  return { pluginId: target.pluginId, slotId: target.slotId,
    ...(typeof target.moduleId === 'string' ? { moduleId: target.moduleId } : {}) };
}

export function createReplacementChoices(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
  let state: HomepageState | undefined;
  const listeners = new Set<() => void>();
  return {
    get: (target: string): ReplacementChoice | undefined =>
      target === homeLayoutAddress && state ? state.current ?? 'mono' : undefined,
    apply(next: HomepageState) {
      if (state && next.revision <= state.revision) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    readLegacy() {
      try {
        const saved = JSON.parse(storage?.getItem(key) ?? '{}');
        if (!saved || (!Object.hasOwn(saved, homeLayoutAddress) && !Object.hasOwn(saved, previousHomepage))) return;
        return { current: decode(saved[homeLayoutAddress]), previous: decode(saved[previousHomepage]) };
      } catch { return undefined; }
    },
    clearLegacy() {
      try {
        const saved = JSON.parse(storage?.getItem(key) ?? '{}');
        delete saved[homeLayoutAddress];
        delete saved[previousHomepage];
        storage?.setItem(key, JSON.stringify(saved));
      } catch (error) { console.warn('Could not clear the migrated homepage choice', error); }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type ReplacementChoices = ReturnType<typeof createReplacementChoices>;

export function replacementPluginId(choice: ReplacementChoice | undefined) {
  return typeof choice === 'object' ? choice.pluginId : undefined;
}

let choices: ReplacementChoices | undefined;
export function getReplacementChoices() {
  return choices ??= createReplacementChoices(globalThis.localStorage);
}
