import { computed, onScopeDispose, shallowRef, type Ref } from 'vue';
import type { Track } from '../../../types/music';
import type { RemoteContext } from '../../remote-client/service';
import { useArtworkResource } from '../../../composables/useArtworkResource';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';

const namespace = 'mono.lyrics-page-ui';
interface ColorSettings {
  useThemeLyricColor?: boolean;
  lyricFontColor?: string;
  lyricHighlightColor?: string;
  lyricGlowColor?: string;
}

export function useDesktopLyricsColors(ctx: RemoteContext, track: Readonly<Ref<Track | null>>) {
  const settings = shallowRef<ColorSettings>({});
  const service = ctx.remote['mono.settings-host-service'];
  let active = true, revision = 0, stop: (() => void) | undefined;
  onScopeDispose(() => { active = false; stop?.(); });

  async function read() {
    const request = ++revision;
    const value = await service.read<ColorSettings>({ namespace });
    if (active && request === revision) settings.value = value ?? {};
  }
  const report = (error: unknown) => { if (active) console.warn('Desktop lyric colors could not be loaded', error); };
  void service.$subscribe('changed', event => {
    if (active && (event as { namespace: string }).namespace === namespace) void read().catch(report);
  }).then(subscription => {
    stop = () => { void subscription.close().catch(report); };
    if (!active) { stop(); return; }
    void subscription.done.catch(report);
    return read();
  }).catch(report);

  const useCover = () => settings.value.useThemeLyricColor === true;
  const artwork = useArtworkResource(() => track.value?.associatedArtwork ?? track.value?.artwork,
    () => track.value?.coverVersion, () => track.value?.id, useCover);
  const cover = useArtworkDominantColor(artwork.url, useCover);
  const lyricColor = computed(() => settings.value.lyricHighlightColor
    || (useCover() ? cover.value || '#a9b8c8' : settings.value.lyricFontColor || '#ff2c69'));
  const lyricGlowColor = computed(() => settings.value.lyricGlowColor || lyricColor.value);
  return { lyricColor, lyricGlowColor };
}
