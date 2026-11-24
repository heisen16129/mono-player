import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { AppTrackDialogsService } from '../../types/appDialogs';

export function useTrackDialogState(getService: () => AppTrackDialogsService | undefined) {
  const snapshot = shallowRef<ReturnType<AppTrackDialogsService['getSnapshot']>>();
  const stop = watch(getService, (service, _previous, cleanup) => {
    snapshot.value = service?.getSnapshot();
    if (service) cleanup(service.subscribe(() => { snapshot.value = service.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  return {
    metadataEditingTrack: computed(() => snapshot.value?.metadataEditingTrack ?? null),
    isSavingTrackMetadata: computed(() => snapshot.value?.isSavingTrackMetadata ?? false),
    trackMetadataError: computed(() => snapshot.value?.trackMetadataError ?? null),
    coverCropTrack: computed(() => snapshot.value?.coverCropTrack ?? null),
    coverCropImagePath: computed(() => snapshot.value?.coverCropImagePath ?? ''),
    isSavingCoverCrop: computed(() => snapshot.value?.isSavingCoverCrop ?? false),
  };
}
