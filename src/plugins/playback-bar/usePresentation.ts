import { onScopeDispose, shallowRef, watch } from 'vue';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';

export function usePresentation(getService: () => PlaybackBarPresentation | undefined) {
  const empty = { manuallyHidden: false, hidden: false };
  const snapshot = shallowRef(getService()?.getSnapshot() ?? empty);
  const stop = watch(getService, (service, _previous, cleanup) => {
    snapshot.value = service?.getSnapshot() ?? empty;
    if (service) cleanup(service.subscribe(() => { snapshot.value = service?.getSnapshot() ?? empty; }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  return snapshot;
}
