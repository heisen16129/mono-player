import { computed, shallowRef, watch, type Ref } from 'vue';
import type { PlaybackService } from '../types';
import type { CurrentPlaybackSnapshot } from '../current';

export function createPlayerPlaybackState(service: Readonly<Ref<PlaybackService | undefined>>) {
  const snapshot = shallowRef<CurrentPlaybackSnapshot>();
  watch(service, (provider, _previous, cleanup) => {
    const sync = () => { snapshot.value = provider?.current.getSnapshot(); };
    if (provider) cleanup(provider.current.subscribe(sync)); sync();
  }, { immediate: true, flush: 'sync' });
  const currentTrack = computed(() => snapshot.value?.track ?? null);
  return { currentTrack, queue: computed(() => snapshot.value?.queue?.tracks ?? []), currentSource: computed(() => currentTrack.value?.path ?? '') };
}
