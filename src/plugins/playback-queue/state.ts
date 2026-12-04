import { readSetting } from '../../plugin-host/ui/featureSettings';
import { effectScope, onScopeDispose, shallowRef, watch } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type { PlaybackQueueContext } from '../../../packages/plugin-contracts/src/playback-queue';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import type {} from '../track-table';

export function registerQueueState(ctx: Context, update: (context: PlaybackQueueContext) => void) {
  const scope = effectScope();
  ctx.effect(() => () => scope.stop());
  scope.run(() => {

    const { activeTrack, queueTracks, isPreparingActiveTrack } = usePlaybackTrack(), { isAudioPlaying } = usePlaybackClock();
    const numbers = shallowRef(ctx.get('mono.track-table')?.numbers);
    const stopNumbers = ctx.on('internal/service', () => {
      numbers.value = ctx.get('mono.track-table')?.numbers;
    });
    onScopeDispose(stopNumbers);
    watch(() => ({ activeTrack: activeTrack.value, queueTracks: queueTracks.value, isPlaying: isAudioPlaying.value,
      isPreparingActiveTrack: isPreparingActiveTrack.value, locale: readSetting('locale'),
      showTrackCovers: readSetting('showTrackCovers'), showTrackNumbers: numbers.value?.show.value ?? true,
    }), update, { immediate: true, flush: 'sync' });
  });
}
