import { computed, shallowRef, watch } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { PlaybackClockSnapshot } from './clock';
import { usePlaybackTrack } from './useTrack';

export function usePlaybackClock() {
  const player = usePlayerStore();
  const { isPreparingActiveTrack } = usePlaybackTrack();
  const snapshot = shallowRef<PlaybackClockSnapshot>({ position: 0, isPlaying: false, speed: 1 });
  watch(() => player.getPlaybackService()?.clock, (service, _previous, cleanup) => {
    const update = () => { snapshot.value = service?.getSnapshot() ?? { position: 0, isPlaying: false, speed: 1 }; };
    update(); if (service) cleanup(service.subscribe(update));
  }, { immediate: true, flush: 'sync' });
  return { playbackTime: computed(() => isPreparingActiveTrack.value ? 0 : snapshot.value.position), isAudioPlaying: computed(() => snapshot.value.isPlaying), playbackSpeed: computed(() => snapshot.value.speed) };
}
