import type { PackageLyricsStyle } from '../../../packages/plugin-contracts/src/lyrics-style';
import type { ConfigValues } from '../../../packages/plugin-contracts/src/config';
import type { PluginConfig } from '../../types/plugin';

function readStyle(value: ConfigValues, key: string): PluginConfig {
  try {
    const raw = JSON.parse(String(value[key] ?? '{}'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

export function packageLyricsStyles(styles: readonly PackageLyricsStyle[]) {
  return styles.map(style => {
    const defaults = Object.fromEntries(style.fields.filter(field => !style.deferredFields?.includes(field.key))
      .map(field => [field.key, field.defaultValue]));
    return {
      ...style, defaults,
      thumbnailUrl: style.thumbnailWebp ? `data:image/webp;base64,${style.thumbnailWebp}` : undefined,
      read(value: ConfigValues): PluginConfig {
        return { ...defaults, ...readStyle(value, style.storageKey) };
      },
      write(value: ConfigValues, changes: PluginConfig): ConfigValues {
        const current = readStyle(value, style.storageKey);
        for (const field of style.fields) {
          const next = changes[field.key];
          if (typeof next === typeof field.defaultValue) {
            if (next === defaults[field.key]) delete current[field.key];
            else current[field.key] = next;
          }
        }
        for (const key of style.privateFields ?? []) {
          if (typeof changes[key] === 'boolean') current[key] = changes[key];
        }
        return { ...value, [style.storageKey]: JSON.stringify(current) };
      },
    };
  });
}
