import {watch,onScopeDispose} from 'vue';
import {useSourcesService} from '../plugin-host/ui/context';
import type { ComputedRef, Ref } from 'vue';
import { getPluginLyricsMetadata } from '../services/pluginSearch';
import type { Track, TrackLyrics } from '../types/music';
import type { PluginSearchTrack } from '../types/plugin';
import { getErrorMessage } from '../utils/error';

export function useLyricsAssociation(options: {
  activeTrack: ComputedRef<Track | null>;
  clearCoverState: () => void;
  closeFontMenu: () => void;
  closeLyricSearchDialog: () => void;
  lyricSearchStatus: Ref<string>;
  lyricTrackKey: (track: PluginSearchTrack) => string;
  onLyricsCleared: () => void;
  onLyricsFound: (
    lyrics: TrackLyrics,
    artwork?: string | null,
    sourceName?: string | null,
    providerId?: string | null,
    trackId?: string | null,
    trackRaw?: unknown,
  ) => void;
  resolvingLyricTrackKey: Ref<string | null>;
  setArtworkCover: (artwork: string) => void;
}) {
  const sources=useSourcesService();
  let generation=0,active=true;
  const invalidate=()=>{generation++;options.resolvingLyricTrackKey.value=null;};
  watch(()=>[sources.value,options.activeTrack.value?.id,options.activeTrack.value?.path],invalidate,{flush:'sync'});
  onScopeDispose(()=>{active=false;invalidate();});

  function defaultLyricSearchQuery() {
    return [options.activeTrack.value?.title, options.activeTrack.value?.artist].filter(Boolean).join(' ').trim();
  }

  async function applyPluginLyrics(track: PluginSearchTrack) {
    if(!active)return;
    const request=++generation;
    const current=()=>active && request===generation;
    const key = options.lyricTrackKey(track);
    options.resolvingLyricTrackKey.value = key;
    options.lyricSearchStatus.value = '';

    try {
      const source = await getPluginLyricsMetadata(sources.value,track);
      if(!current())return;
      if (!source) {
        options.lyricSearchStatus.value = '暂无歌词';
        return;
      }
      const variant = source.lyrics.find((item) => item.format === source.defaultFormat) ?? source.lyrics[0] ?? null;
      if (!variant?.content.trim()) {
        options.lyricSearchStatus.value = '这个结果没有可用歌词';
        return;
      }

      const artwork = track.artwork?.trim() || null;
      if (artwork) {
        options.setArtworkCover(artwork);
      }
      options.onLyricsFound(
        source,
        artwork,
        track.providerName,
        track.providerId,
        track.id,
        track.sourceRaw ?? track,
      );
      options.closeLyricSearchDialog();
    } catch (error) {
      if(current())options.lyricSearchStatus.value = getErrorMessage(error);
    } finally {
      if (current() && options.resolvingLyricTrackKey.value === key) {
        options.resolvingLyricTrackKey.value = null;
      }
    }
  }

  function clearAssociatedLyrics() {
    invalidate();
    options.clearCoverState();
    options.onLyricsCleared();
    options.closeFontMenu();
  }

  return {
    applyPluginLyrics,
    clearAssociatedLyrics,
    defaultLyricSearchQuery,
  };
}
