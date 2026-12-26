import { computed, effectScope, shallowRef, watch } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../sources';
import { usePlaybackTrack } from '../playback/useTrack';
import { queueSourceKey } from '../playback/utils/queueSource';
import { createPlaybackLyricsResults, type PlaybackLyricsResult } from '../../models/playbackLyrics';
import { useOnlineLyricsLoader } from './usePlaybackLyrics';
import type { Track } from '../../types/music';

export const onlineLyricsResult = shallowRef<PlaybackLyricsResult | null>(null);
export function registerOnlinePlaybackLyrics(ctx: Context) {
  const results = createPlaybackLyricsResults(onlineLyricsResult), scope = effectScope();
  ctx.effect(() => () => { scope.stop(); results.dispose(); });
  scope.run(() => {
    const { currentPlaybackTrack: activeTrack } = usePlaybackTrack();
    const onlineKey = (track: Track | null) => track?.sourceProviderId && track.sourceId ? `${track.sourceProviderId}:${track.sourceId}` : null;
    watch(() => activeTrack.value ? queueSourceKey(activeTrack.value) : null, () => results.begin(activeTrack.value), { immediate: true, flush: 'sync' });
    useOnlineLyricsLoader({ sources: computed(() => ctx['mono.sources']), activeTrack, onlineActiveTrackKey: computed(() => onlineKey(activeTrack.value)),
      getOnlineTrackKey: track => `${track.providerId}:${track.id}`,
      updateActiveTrackSourceLyrics(lyrics, providerName, providerId, trackId, trackRaw) {
        const track = activeTrack.value;
        if (track) results.write(track, { lyrics: { ...lyrics, providerName, providerId, trackId, trackRaw } });
      }, updateLyricsViewStateForRequest: results.status,
    });
  });
  return results;
}
