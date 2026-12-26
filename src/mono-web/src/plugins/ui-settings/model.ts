export interface SettingsTab { readonly id: string; readonly label: string; readonly englishLabel: string; readonly order: number; readonly configFields?: readonly string[]; readonly rendererIds?: readonly string[] }
interface PanelReader {
  id: string;
  snapshot(): unknown;
  read(): Promise<void>;
  setVisible(visible: boolean): void;
}

export interface SettingsTabsService {
  registerPanelReader(tab: string, reader: PanelReader): () => void;
  readSettingsPanel(input: { tab: string }): Promise<Record<string, unknown>>;
  openPanel(tab: string): () => void;
  getSnapshot(): readonly SettingsTab[];
  subscribe(listener: () => void): () => void;
  register(tab: SettingsTab): () => void;
}
export function createSettingsTabs(): SettingsTabsService & { dispose(): void } {
  const entries = new Map<string, SettingsTab>(), listeners = new Set<() => void>();
  const readers = new Map<string, Set<PanelReader>>();
  const open = new Map<string, number>();
  let active = true;
  async function readSettingsPanel({ tab }: { tab: string }) {
    const group = [...readers.get(tab) ?? []];
    await Promise.allSettled(group.map(reader => reader.read()));
    return Object.fromEntries(group.map(reader => [reader.id, reader.snapshot()]));
  }
  let snapshot: readonly SettingsTab[] = Object.freeze([]);
  function publish() {
    snapshot = Object.freeze([...entries.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)));
    for (const listener of [...listeners]) listener();
  }
  return {
    registerPanelReader(tab, reader) {
      if (!active) throw new Error('Settings tabs stopped');
      let group = readers.get(tab);
      if (!group) readers.set(tab, group = new Set());
      group.add(reader);
      if (open.has(tab)) { reader.setVisible(true); void reader.read(); }
      return () => {
        reader.setVisible(false);
        group.delete(reader);
        if (!group.size) readers.delete(tab);
      };
    },
    readSettingsPanel,
    openPanel(tab) {
      const count = open.get(tab) ?? 0;
      open.set(tab, count + 1);
      if (count === 0) {
        for (const reader of readers.get(tab) ?? []) reader.setVisible(true);
        void readSettingsPanel({ tab });
      }
      return () => {
        const remaining = (open.get(tab) ?? 1) - 1;
        if (remaining > 0) { open.set(tab, remaining); return; }
        open.delete(tab);
        for (const reader of readers.get(tab) ?? []) reader.setVisible(false);
      };
    },
    getSnapshot: () => snapshot,
    subscribe(listener) { if (!active) throw new Error('Settings tabs stopped'); listeners.add(listener); return () => { listeners.delete(listener); }; },
    register(tab) {
      if (!active || entries.has(tab.id)) throw new Error('Settings tab unavailable');
      const entry = Object.freeze({ ...tab }); entries.set(tab.id, entry); publish();
      return () => { if (active && entries.get(tab.id) === entry) { entries.delete(tab.id); publish(); } };
    },
    dispose() { active = false; for (const group of readers.values()) for (const reader of group) reader.setVisible(false); readers.clear(); open.clear(); entries.clear(); snapshot = Object.freeze([]); listeners.clear(); },
  };
}
