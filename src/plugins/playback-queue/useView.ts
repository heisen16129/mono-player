import { onScopeDispose, shallowRef, watch } from 'vue';
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';

export function useQueueView(getService: () => PlaybackQueueService) {
  const state = shallowRef(getService().getSnapshot());
  const stop = watch(getService, (service, _old, cleanup) => {
    state.value = service.getSnapshot(); cleanup(service.subscribe(() => { state.value = service.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop); return state;
}
