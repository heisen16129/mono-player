import type { Context } from '@deepseek-ai/cordis';
import type {} from '../plugin-manager-ui/events';
import { listHostPackages } from '../../plugin-host/package-management/packages';
import { translations } from './translations';

export function registerPackageLanguages(ctx: Context) {
  const active = new Map<string, { revision: string; release(): void }>();
  let disposed = false, generation = 0;
  async function refresh() {
    const current = ++generation;
    try {
      const packages = await listHostPackages(ctx);
      if (disposed || current !== generation) return;
      const wanted = new Map(packages.filter(item => item.trust !== 'builtin' && item.desired === 'enabled'
        && item.dataVersion === item.manifest.dataVersion && item.manifest.languagePack)
        .map(item => [item.manifest.id, item]));
      for (const [id, entry] of active) {
        if (wanted.get(id)?.revision === entry.revision) continue;
        entry.release();
        active.delete(id);
      }
      for (const [id, item] of wanted) {
        if (active.has(id)) continue;
        try {
          const release = translations.register(item.manifest.languagePack!);
          active.set(id, { revision: item.revision, release });
        } catch (error) { console.warn('Language pack could not register', id, error); }
      }
    } catch (error) { if (!disposed) console.warn('Language packages could not refresh', error); }
  }
  const stop = ctx.on('mono/plugins/catalog-changed', () => { void refresh(); });
  void refresh();
  return () => {
    disposed = true;
    generation++;
    stop();
    for (const entry of active.values()) entry.release();
    active.clear();
  };
}
