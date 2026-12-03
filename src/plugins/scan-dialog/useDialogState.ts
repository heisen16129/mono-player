import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { ScanDialogService } from '../../../packages/plugin-contracts/src/scan-dialog';

export function useScanDialogState(getService: () => ScanDialogService | undefined, getLocale: () => string) {
  const snapshot = shallowRef<ReturnType<ScanDialogService['getSnapshot']>>();
  const stop = watch(getService, (service, _previous, cleanup) => {
    snapshot.value = service?.getSnapshot();
    if (service) cleanup(service.subscribe(() => { snapshot.value = service.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  const elapsedSeconds = shallowRef(0);
  watch(() => snapshot.value?.open ?? false, (open) => {
    if (open && !snapshot.value?.task.running) elapsedSeconds.value = 0;
  }, { flush: 'sync' });
  const stopTimer = watch(() => snapshot.value?.task.running ?? false, (running, _previous, cleanup) => {
    if (!running) return;
    const startedAt = performance.now();
    elapsedSeconds.value = 0;
    const update = () => { elapsedSeconds.value = Math.floor((performance.now() - startedAt) / 1000); };
    const timer = window.setInterval(update, 1000);
    cleanup(() => { update(); window.clearInterval(timer); });
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stopTimer);
  return {
    isScanDialogOpen: computed(() => snapshot.value?.open ?? false),
    scanFolders: computed(() => [...(snapshot.value?.folders ?? [])]),
    isConfirmingScan: computed(() => snapshot.value?.task.running ?? false),
    isCancelingScan: computed(() => snapshot.value?.task.canceling ?? false),
    scanProgressText: computed(() => {
      const task = snapshot.value?.task;
      if (!task?.running) return elapsedSeconds.value ? `${getLocale() === 'en-US' ? 'Elapsed' : '耗时'} ${Math.floor(elapsedSeconds.value / 60)}:${String(elapsedSeconds.value % 60).padStart(2, '0')}` : '';
      const progress = task.progress;
      const total = progress?.totalFolders ?? 0, completed = progress?.completedFolders ?? 0;
      const prefix = total > 1 ? `${Math.min(completed + 1, total)}/${total} - ` : '';
      const label = getLocale() === 'en-US' ? 'tracks scanned' : '首歌曲已扫描';
      const path = progress?.currentFolder ?? '', folder = path.split(/[\\/]/).pop() || path;
      const duration = `${Math.floor(elapsedSeconds.value / 60)}:${String(elapsedSeconds.value % 60).padStart(2, '0')}`;
      return `${prefix}${progress?.scannedTracks ?? 0} ${label}${folder ? ` - ${folder}` : ''} · ${getLocale() === 'en-US' ? 'Elapsed' : '耗时'} ${duration}`;
    }),
  };
}
