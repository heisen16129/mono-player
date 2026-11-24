import { ref } from 'vue';
import type { LyricsRendererPlugin } from '../types/lyricsRenderer';

const rendererPlugins = new Map<string, LyricsRendererPlugin>();
export const lyricsRendererRegistryVersion = ref(0);

export const DEFAULT_LYRICS_RENDERER_ID = 'classic';

export function registerLyricsRenderer(plugin: LyricsRendererPlugin, replaceExisting = false) {
  const id = plugin.id.trim();
  if (!id) throw new Error('歌词渲染插件必须提供 id。');
  if (rendererPlugins.has(id) && !replaceExisting) throw new Error(`歌词渲染插件已注册：${id}`);

  const registration = { ...plugin, id };
  rendererPlugins.set(id, registration);
  lyricsRendererRegistryVersion.value += 1;
  return () => {
    if (rendererPlugins.get(id) !== registration) return;
    rendererPlugins.delete(id);
    lyricsRendererRegistryVersion.value += 1;
  };
}

export function unregisterLyricsRenderer(id: string) {
  if (rendererPlugins.delete(id)) lyricsRendererRegistryVersion.value += 1;
}

export function listLyricsRenderers() {
  return [...rendererPlugins.values()];
}

export function getLyricsRenderer(id: string | null | undefined) {
  return id ? rendererPlugins.get(id) ?? null : null;
}
