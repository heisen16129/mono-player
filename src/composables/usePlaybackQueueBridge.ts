import { onScopeDispose, watch, type ShallowRef } from 'vue';
import type { PlaybackQueueContext, PlaybackQueueService } from '../../packages/plugin-contracts/src/playback-queue';
import type { Track } from '../types/music';

/** Publishes existing playback state; this owns neither the queue nor audio. */
export function usePlaybackQueueBridge(service: ShallowRef<PlaybackQueueService | undefined>, context: () => PlaybackQueueContext, play: (track: Track) => void | Promise<void>) {
  const stop = watch(service, (provider, _previous, cleanup) => {
    if (!provider) return;
    const connection = provider.connect(play);
    const stopContext = watch(context, value => connection.update(value), { immediate: true, flush: 'sync' });
    cleanup(() => { stopContext(); connection.dispose(); });
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
}
