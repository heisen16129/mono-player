import { onScopeDispose, shallowRef, watch } from 'vue';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';

export function usePresentation(getService: () => PlaybackBarPresentation) {
  const snapshot = shallowRef(getService().getSnapshot());
  const stop = watch(getService, (service, _previous, cleanup) => {
    snapshot.value = service.getSnapshot();
    cleanup(service.subscribe(() => { snapshot.value = service.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  return snapshot;
}
