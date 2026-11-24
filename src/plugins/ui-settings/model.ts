export interface SettingsTab { readonly id: string; readonly label: string; readonly englishLabel: string; readonly order: number; readonly configFields?: readonly string[]; readonly rendererIds?: readonly string[] }
export interface SettingsTabsService {
  getSnapshot(): readonly SettingsTab[];
  subscribe(listener: () => void): () => void;
  register(tab: SettingsTab): () => void;
}
export function createSettingsTabs(): SettingsTabsService & { dispose(): void } {
  const entries = new Map<string, SettingsTab>(), listeners = new Set<() => void>();
  let active = true;
  let snapshot: readonly SettingsTab[] = Object.freeze([]);
  function publish() {
    snapshot = Object.freeze([...entries.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)));
    for (const listener of [...listeners]) listener();
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { if (!active) throw new Error('Settings tabs stopped'); listeners.add(listener); return () => { listeners.delete(listener); }; },
    register(tab) {
      if (!active || entries.has(tab.id)) throw new Error('Settings tab unavailable');
      const entry = Object.freeze({ ...tab }); entries.set(tab.id, entry); publish();
      return () => { if (active && entries.get(tab.id) === entry) { entries.delete(tab.id); publish(); } };
    },
    dispose() { active = false; entries.clear(); snapshot = Object.freeze([]); listeners.clear(); },
  };
}
