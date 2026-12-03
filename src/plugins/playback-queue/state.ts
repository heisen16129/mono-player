import { effectScope, watch } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type { PlaybackQueueContext } from '../../../packages/plugin-contracts/src/playback-queue';
import { usePlayerStore } from '../../stores/player';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';

export function registerQueueState(ctx: Context, update: (context: PlaybackQueueContext) => void) {
  const scope = effectScope();
  ctx.effect(() => () => scope.stop());
  scope.run(() => {
    const player = usePlayerStore();
    const { activeTrack, queueTracks, isPreparingActiveTrack } = usePlaybackTrack(), { isAudioPlaying } = usePlaybackClock();
    watch(() => ({ activeTrack: activeTrack.value, queueTracks: queueTracks.value, isPlaying: isAudioPlaying.value,
      isPreparingActiveTrack: isPreparingActiveTrack.value, locale: player.settings.locale,
      showTrackCovers: player.settings.showTrackCovers, showTrackNumbers: player.settings.showTrackNumbers,
    }), update, { immediate: true, flush: 'sync' });
  });
}
