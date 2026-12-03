import type { HostPackage } from '../../../plugin-host/package-management/packages';
import type { DesktopStyles } from '../styles';

export interface CardCatalogHost {
  list(): Promise<HostPackage[]>;
  subscribe(changed: () => void): () => void;
  report(error: unknown): void;
}
export function createCardCatalog(styles: DesktopStyles, host: CardCatalogHost, component: unknown) {
  let active = true, version = 0;
  const entries = new Map<string, { fingerprint: string; release(): void }>();
  const fingerprint = (item: HostPackage) => JSON.stringify([item.revision, item.grants, item.manifest.modules[0].desktopCard]);
  async function refresh() {
    if (!active) return;
    const current = ++version;
    try {
      const packages = await host.list();
      if (!active || current !== version) return;
      const eligible = packages.filter(item => item.trust !== 'builtin' && item.desired === 'enabled'
        && item.dataVersion === item.manifest.dataVersion && item.manifest.modules.length === 1
        && item.manifest.modules[0].runtime === 'isolated-web' && item.manifest.modules[0].desktopCard
        && ['services.call', 'playback.read', 'lyrics.read'].every(permission => item.grants.includes(permission)));
      const wanted = new Map(eligible.map(item => [item.manifest.id, item]));
      for (const [id, entry] of entries) {
        if (wanted.has(id) && fingerprint(wanted.get(id)!) === entry.fingerprint) continue;
        entry.release(); entries.delete(id);
      }
      for (const [id, item] of wanted) {
        if (entries.has(id)) continue;
        const card = item.manifest.modules[0].desktopCard!;
        const release = styles.register([{ value: `plugin:${id}`, label: card.name, width: card.width, height: card.height,
          component: component as import('vue').Component,
          bindings: { pluginId: id, expectedRevision: item.revision, canControl: item.grants.includes('playback.control'), canReadArtwork: item.grants.includes('files.read') },
        }]);
        entries.set(id, { fingerprint: fingerprint(item), release });
      }
    } catch (error) { if (active && current === version) host.report(error); }
  }
  const stop = host.subscribe(() => { void refresh(); });
  void refresh();
  return { refresh, dispose() {
    if (!active) return;
    active = false; version++; stop();
    for (const entry of entries.values()) entry.release();
    entries.clear();
  } };
}
