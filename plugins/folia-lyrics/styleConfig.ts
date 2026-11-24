import type { ConfigSnapshot, ConfigValues } from '../../packages/plugin-contracts/src/config';
import type { createPluginConfig } from '../../src/plugins/plugin-config/client';
import catalog from './styles.json';

export function styleConfig(base: ReturnType<typeof createPluginConfig>, mode: string) {
  const defaults = Object.fromEntries(catalog.find(style => style.mode === mode)?.fields
    ? Object.entries(catalog.find(style => style.mode === mode)!.fields).map(([key, field]) => [key, field.default]) : []);
  const decode = (snapshot: ConfigSnapshot): ConfigSnapshot => {
    const value = JSON.parse(String(snapshot.value[mode] ?? '{}'));
    return { ...snapshot, value: { ...Object.fromEntries(Object.entries(defaults).filter(([key]) => key !== 'useStyleDefaultBackground')), ...value, ...(mode + 'Images' in snapshot.value ? { canvasImages: snapshot.value[mode + 'Images'] } : {}) } };
  };
  return {
    async get() { return decode(await base.get()); },
    async watch(listener: (snapshot: ConfigSnapshot) => void | Promise<void>) {
      return base.watch(snapshot => listener(decode(snapshot)));
    },
    async set(snapshot: ConfigSnapshot, value: ConfigValues) {
      const current = await base.get();
      const { canvasImages, ...settings } = value;
      const saved = Object.fromEntries(Object.entries(settings).filter(([key, next]) => key === 'useStyleDefaultBackground' || next !== defaults[key]));
      return decode(await base.set({ ...current, revision: snapshot.revision },
        { ...current.value, [mode]: JSON.stringify(saved),
          ...(canvasImages !== undefined ? { [mode + 'Images']: canvasImages } : {}) }));
    },
  };
}
