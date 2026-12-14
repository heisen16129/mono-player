import type { PluginConfigSchema } from '../../../../packages/plugin-contracts/src/config';
import type { HostPackage } from '../../../plugin-host/package-management/packages';

/** A catalog record supplies metadata only. The isolated page is mounted on selection. */
export function externalLyricsBackgrounds(packages: readonly HostPackage[]) {
  return new Map(packages.filter(item => {
    if (item.trust === 'builtin' || item.desired !== 'enabled'
        || item.dataVersion !== item.manifest.dataVersion || !item.grants.includes('playback.read')
        || !/^[a-zA-Z0-9._-]{1,128}$/.test(item.manifest.id)) return false;
    const pages = item.manifest.modules.filter(module => module.runtime === 'isolated-web');
    return pages.length === 1 && pages[0].lyricsBackground === true;
  }).map(item => [item.manifest.id, item] as const));
}

export function numericBackgroundOptions(schema?: PluginConfigSchema) {
  const options: Record<string, { label: string; min: number; max: number; step: number; default: number }> = Object.create(null);
  for (const [key, field] of Object.entries(schema?.fields ?? {})) {
    if (field.type !== 'number' || !Number.isFinite(field.default)) continue;
    const min = field.minimum ?? 0;
    const max = field.maximum ?? Math.max(100, min, field.default);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) continue;
    options[key] = { label: field.title, min, max,
      step: [min, max, field.default].some(value => !Number.isInteger(value)) ? .01 : 1,
      default: Math.max(min, Math.min(max, field.default)) };
  }
  return Object.keys(options).length ? options : undefined;
}
