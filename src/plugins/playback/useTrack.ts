import { computed, shallowRef, watch } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { selectedTrack } from '../track-table/selection';
import { preparingPlaybackTrack } from './preparing';
import { isSameQueueSource } from './utils/queueSource';
import type { CurrentPlaybackSnapshot } from './current';

export function usePlaybackTrack() {
  const player = usePlayerStore(), snapshot = shallowRef<CurrentPlaybackSnapshot>();
  watch(() => player.getPlaybackService()?.current, (service, _previous, cleanup) => {
    const sync = () => { snapshot.value = service?.getSnapshot(); };
    if (service) cleanup(service.subscribe(sync)); sync();
  }, { immediate: true, flush: 'sync' });
  const isPreparingActiveTrack = computed(() => Boolean(preparingPlaybackTrack.value &&
    (!snapshot.value?.track || !isSameQueueSource(preparingPlaybackTrack.value, snapshot.value.track))));
  return {
    currentPlaybackTrack: computed(() => snapshot.value?.track ?? null),
    activeTrack: computed(() => isPreparingActiveTrack.value ? preparingPlaybackTrack.value : snapshot.value?.track ?? selectedTrack.value ?? null),
    queueTracks: computed(() => snapshot.value?.queue?.tracks ?? []),
    isPreparingActiveTrack,
  };
}
