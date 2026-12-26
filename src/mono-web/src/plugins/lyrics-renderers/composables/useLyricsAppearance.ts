import { readSetting, whenSettingsSaved } from '../../../plugin-host/ui/featureSettings';
import { computed, shallowReactive, watch } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
import { normalizeLyricsBackground } from '../store/settingsNormalizers';
import type { LyricsBackgroundSettings } from '../types/background';
import { getLyricsRenderer, lyricsRendererRegistryVersion } from '../registry';
import { activeLyricsStyleId, activeLyricsRendererConfig } from '../useSettings';
import { appearanceStyle, defaultAppearance, normalizeAppearance, type LyricsAppearancePatch } from '../appearance';

const namespace = 'mono.lyrics-appearance';
const profiles = shallowReactive(new Map<string, ReturnType<typeof normalizeAppearance>>());
const loads = new Map<string, Promise<void>>();
const writes = new Map<string, Promise<void>>();
const defaults = normalizeAppearance(defaultAppearance);
const settings = computed(() => profiles.get(activeLyricsStyleId.value) ?? defaults);
const resolvedProfiles = shallowReactive(new Set<string>());
export const lyricsAppearanceResolved = computed(() => resolvedProfiles.has(activeLyricsStyleId.value));
export const followsHomeLyricsBackground = computed(() => settings.value.backgroundMode === 'home');
const usesPluginBackground = computed(() => {
  if (followsHomeLyricsBackground.value) return false;
  lyricsRendererRegistryVersion.value;
  const key = getLyricsRenderer(activeLyricsStyleId.value)?.defaultBackgroundConfigKey;
  return key !== undefined && activeLyricsRendererConfig.value?.[key] === true;
});

export function useLyricsAppearance() {

  const remote = usePluginContext().remote['mono.settings-host-service'];

  async function hydrate(id = activeLyricsStyleId.value) {
    if (profiles.has(id)) return;
    const pending = loads.get(id);
    if (pending) return pending;
    const request = (async () => {
      const saved = await remote.read<Record<string, unknown>>({ namespace: `${namespace}.${id}` });
      profiles.set(id, normalizeAppearance(saved));
    })().finally(() => { resolvedProfiles.add(id); loads.delete(id); });
    loads.set(id, request);
    return request;
  }

  function update(patch: LyricsAppearancePatch, id = activeLyricsStyleId.value) {
    const current = JSON.parse(JSON.stringify(patch));
    const request = (writes.get(id) ?? Promise.resolve()).catch(() => {}).then(async () => {
      await hydrate(id);
      const previous = profiles.get(id) ?? defaults;
      const next = normalizeAppearance({
        lyricFontSize: readSetting('lyricFontSize'),
        lyricFontColor: readSetting('lyricFontColor'),
        lyricHighlightColor: readSetting('lyricHighlightColor'),
        lyricGlowColor: readSetting('lyricGlowColor'),
        useThemeLyricColor: readSetting('useThemeLyricColor'),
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
    return settings.value.mediaByBackground?.[mode] ?? readSetting('lyricsBackground');
  }
  function mediaProfile(mode: string) {
    return settings.value.mediaByBackground?.[mode] ? { styleId: activeLyricsStyleId.value, backgroundId: mode } : undefined;
  }
  function updateMedia(mode: string, patch: Partial<LyricsBackgroundSettings>) {
    return update({ mediaByBackground: { [mode]: normalizeLyricsBackground({ ...mediaFor(mode), ...patch }) } });
  }
  function whenSaved() {
    return writes.get(activeLyricsStyleId.value) ?? whenSettingsSaved('mono.background-media');
  }

  return { settings, usesPluginBackground, mediaFor, mediaProfile, updateMedia, whenSaved, style: computed(() => appearanceStyle(settings.value)), hydrate, update };
}
