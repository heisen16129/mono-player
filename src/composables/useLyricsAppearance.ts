import { computed, shallowReactive, watch } from 'vue';
import { usePluginContext } from '../plugins/remote-client/vue';
import { usePlayerStore } from '../stores/player';
import { normalizeLyricsBackground } from '../stores/player/settingsNormalizers';
import type { LyricsBackgroundSettings } from '../types/music';
import { getLyricsRenderer, lyricsRendererRegistryVersion } from '../lyrics-renderers/registry';
import { activeLyricsStyleId, activeLyricsRendererConfig } from './useLyricsRendererSettings';
import { appearanceStyle, defaultAppearance, normalizeAppearance, type LyricsAppearancePatch } from '../plugins/lyrics-renderers/appearance';

const namespace = 'mono.lyrics-appearance';
const profiles = shallowReactive(new Map<string, ReturnType<typeof normalizeAppearance>>());
const loads = new Map<string, Promise<void>>();
const writes = new Map<string, Promise<void>>();
const defaults = normalizeAppearance(defaultAppearance);
const settings = computed(() => profiles.get(activeLyricsStyleId.value) ?? defaults);
const usesPluginBackground = computed(() => {
  lyricsRendererRegistryVersion.value;
  const key = getLyricsRenderer(activeLyricsStyleId.value)?.defaultBackgroundConfigKey;
  return key !== undefined && activeLyricsRendererConfig.value?.[key] === true;
});

export function useLyricsAppearance() {
  const player = usePlayerStore();
  const remote = usePluginContext().remote['mono.settings'];

  async function hydrate(id = activeLyricsStyleId.value) {
    if (profiles.has(id)) return;
    const pending = loads.get(id);
    if (pending) return pending;
    const request = (async () => {
      const saved = await remote.read<Record<string, unknown>>({ namespace: `${namespace}.${id}` });
      profiles.set(id, normalizeAppearance(saved));
    })().finally(() => loads.delete(id));
    loads.set(id, request);
    return request;
  }

  function update(patch: LyricsAppearancePatch, id = activeLyricsStyleId.value) {
    const current = JSON.parse(JSON.stringify(patch));
    const request = (writes.get(id) ?? Promise.resolve()).catch(() => {}).then(async () => {
      await hydrate(id);
      const previous = profiles.get(id) ?? defaults;
      const next = normalizeAppearance({
        lyricFontSize: player.settings.lyricFontSize,
        lyricFontColor: player.settings.lyricFontColor,
        lyricHighlightColor: player.settings.lyricHighlightColor,
        lyricGlowColor: player.settings.lyricGlowColor,
        useThemeLyricColor: player.settings.useThemeLyricColor,
        ...Object.fromEntries(Object.entries(previous).filter(([, value]) => value !== undefined)), ...current,
        backgroundOptions: { ...previous.backgroundOptions, ...current.backgroundOptions },
        mediaByBackground: { ...previous.mediaByBackground, ...current.mediaByBackground },
        backgrounds: { ...previous.backgrounds, ...current.backgrounds },
      });
      profiles.set(id, next);
      try {
        const saved = await remote.update({ namespace: `${namespace}.${id}`, patch: JSON.parse(JSON.stringify(next)) });
        profiles.set(id, normalizeAppearance(saved));
      } catch (error) {
        profiles.set(id, previous);
        throw error;
      }
    }).finally(() => { if (writes.get(id) === request) writes.delete(id); });
    writes.set(id, request);
    return request;
  }

  watch(activeLyricsStyleId, id => { void hydrate(id).catch(console.warn); });
  function mediaFor(mode: string) {
    return settings.value.mediaByBackground?.[mode] ?? player.settings.lyricsBackground;
  }
  function mediaProfile(mode: string) {
    return settings.value.mediaByBackground?.[mode] ? { styleId: activeLyricsStyleId.value, backgroundId: mode } : undefined;
  }
  function updateMedia(mode: string, patch: Partial<LyricsBackgroundSettings>) {
    return update({ mediaByBackground: { [mode]: normalizeLyricsBackground({ ...mediaFor(mode), ...patch }) } });
  }
  function whenSaved() {
    return writes.get(activeLyricsStyleId.value) ?? player.whenSettingsSaved();
  }

  return { settings, usesPluginBackground, mediaFor, mediaProfile, updateMedia, whenSaved, style: computed(() => appearanceStyle(settings.value)), hydrate, update };
}
