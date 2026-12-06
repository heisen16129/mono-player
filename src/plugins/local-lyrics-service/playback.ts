import { computed, effectScope, shallowRef, watch } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type { LocalLyricsSource } from '../../../packages/plugin-contracts/src/lyrics';
import { usePlaybackTrack } from '../playback/useTrack';
import { isRemoteTrack } from '../playback/utils/playback';
import { queueSourceKey } from '../playback/utils/queueSource';
import { createPlaybackLyricsResults, type PlaybackLyricsResult } from '../../models/playbackLyrics';
import { useLocalLyricsLoader } from './usePlaybackLyrics';

export const localLyricsResult = shallowRef<PlaybackLyricsResult | null>(null);
export function registerLocalPlaybackLyrics(ctx: Context, source: LocalLyricsSource) {
  const results = createPlaybackLyricsResults(localLyricsResult), scope = effectScope();
  ctx.effect(() => () => { scope.stop(); results.dispose(); });
  scope.run(() => {
    const { activeTrack, currentPlaybackTrack, isPreparingActiveTrack } = usePlaybackTrack();
    watch(() => activeTrack.value ? queueSourceKey(activeTrack.value) : null, () => results.begin(activeTrack.value), { immediate: true, flush: 'sync' });
    useLocalLyricsLoader({ localLyricsSource: computed(() => source), activeTrack, currentPlaybackTrack, isPreparingActiveTrack,
      onlineActiveTrack: computed(() => activeTrack.value && isRemoteTrack(activeTrack.value) ? activeTrack.value : null), isRemoteTrack,
      applyLocalTrackLyrics: (track, lyrics) => results.write(track, { lyrics }), updateLyricsViewStateForRequest: results.status,
    });
  });
  return results.subscribeUpdates;
}
