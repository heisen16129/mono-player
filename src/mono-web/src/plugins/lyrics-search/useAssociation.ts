import { usePluginContext } from '../remote-client/vue';
import type {} from './index';
import {watch,onScopeDispose} from 'vue';
import {useSourcesService} from '../../plugin-host/ui/context';
import type { ComputedRef, Ref } from 'vue';
import { getPluginLyricsMetadata } from './services/search';
import type { Track } from '../../types/music';
import type { PluginSearchTrack } from '../../types/plugin';
import { getErrorMessage } from '../../utils/error';

export function useLyricsAssociation(options: {
  activeTrack: ComputedRef<Track | null>;
  closeLyricSearchDialog: () => void;
  lyricSearchStatus: Ref<string>;
  lyricTrackKey: (track: PluginSearchTrack) => string;
  resolvingLyricTrackKey: Ref<string | null>;
}) {
  const sources=useSourcesService();
  const ctx = usePluginContext();
  let generation=0,active=true;
  const invalidate=()=>{generation++;options.resolvingLyricTrackKey.value=null;};
  watch(()=>[sources.value,options.activeTrack.value?.id,options.activeTrack.value?.path],invalidate,{flush:'sync'});
  onScopeDispose(()=>{active=false;invalidate();});

  async function applyPluginLyrics(track: PluginSearchTrack) {
    const associations = ctx.get('mono.lyrics-search');
    if(!active || !associations)return;
    const target = options.activeTrack.value;
    if (!target) return;
    const request=++generation;
    const current=()=>active && request===generation && ctx.get('mono.lyrics-search')===associations;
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
      const previous = target.associatedLyrics ?? target.lyrics;
      associations.associate(target, {
        ...source, providerName: track.providerName, providerId: track.providerId, trackId: track.id,
        defaultFormat: source.defaultFormat ?? previous?.defaultFormat ?? source.lyrics[0]?.format ?? null,
        trackRaw: track.sourceRaw ?? track,
      }, artwork ?? target.associatedArtwork ?? null);
      options.closeLyricSearchDialog();
    } catch (error) {
      if(current())options.lyricSearchStatus.value = getErrorMessage(error);
    } finally {
      if (current() && options.resolvingLyricTrackKey.value === key) {
        options.resolvingLyricTrackKey.value = null;
      }
    }
  }

  return { applyPluginLyrics };
}
