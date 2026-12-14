import { computed, onScopeDispose, shallowRef, type Ref } from 'vue';
import type { Track } from '../../../types/music';
import type { RemoteContext } from '../../remote-client/service';
import { useArtworkResource } from '../../../composables/useArtworkResource';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import {
  lyricsAppearanceNamespace, lyricsFallbackColorNamespace, lyricsRendererSelectionNamespace,
  lyricsPaletteUsesCover, readCurrentLyricsAppearance, resolveLyricsPalette, type LyricsColorSettings,
} from '../../lyrics-renderers/currentAppearance';

export function useDesktopLyricsColors(ctx: RemoteContext, track: Readonly<Ref<Track | null>>) {
  const settings = shallowRef<LyricsColorSettings>({ useThemeLyricColor: true });
  const service = ctx.remote['mono.settings-host-service'];
  let active = true, revision = 0, stop: (() => void) | undefined;
  let currentNamespace: string | undefined;
  let loading = false;
  onScopeDispose(() => { active = false; stop?.(); });

  async function read() {
    const request = ++revision;
    const isCurrent = () => active && request === revision;
    loading = true;
    try {
      const result = await readCurrentLyricsAppearance(service, isCurrent);
      if (result && isCurrent()) {
        currentNamespace = result.namespace;
        settings.value = result.colors;
      }
    } finally {
      if (isCurrent()) loading = false;
    }
  }
  const report = (error: unknown) => { if (active) console.warn('Desktop lyric colors could not be loaded', error); };
  void service.$subscribe('changed', event => {
    const { namespace } = event as { namespace: string };
    if (active && (
      namespace === lyricsRendererSelectionNamespace || namespace === lyricsFallbackColorNamespace
      || namespace === currentNamespace
      || ((loading || !currentNamespace) && namespace.startsWith(lyricsAppearanceNamespace + '.'))
    )) void read().catch(report);
  }).then(subscription => {
    stop = () => { void subscription.close().catch(report); };
    if (!active) { stop(); return; }
    void subscription.done.catch(report);
    return read();
  }).catch(report);

  const useCover = () => lyricsPaletteUsesCover(settings.value);
  const artwork = useArtworkResource(() => track.value?.associatedArtwork || track.value?.artwork,
    () => track.value?.coverVersion, () => track.value?.id, useCover);
  const cover = useArtworkDominantColor(artwork.url, useCover);
  const palette = computed(() => resolveLyricsPalette(settings.value, cover.value));
  return {
    lyricBaseColor: computed(() => palette.value.base),
    lyricColor: computed(() => palette.value.highlight),
    lyricGlowColor: computed(() => palette.value.glow),
  };
}
