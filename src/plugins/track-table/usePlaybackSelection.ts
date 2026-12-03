import { watch } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { queueSourceKey, isSameQueueSource } from '../playback/utils/queueSource';
import { selectedTrack } from './selection';

export function usePlaybackSelection() {
  const player = usePlayerStore();
  watch(() => player.getPlaybackService()?.current, (service, _previous, cleanup) => {
    let previousSource: string | null = null, initial = true;
    const update = () => {
      const track = service?.getSnapshot().track ?? null;
      const source = track ? queueSourceKey(track) : null;
      if (initial || source !== previousSource || (track && selectedTrack.value && isSameQueueSource(track, selectedTrack.value))) {
        selectedTrack.value = track;
      }
      previousSource = source; initial = false;
    };
    update();
    if (service) cleanup(service.subscribe(update));
  }, { immediate: true, flush: 'sync' });
}
