import { onScopeDispose,ref,watch,type Ref } from 'vue';
import type { Track } from '../../../types/music';
import type { LibraryService } from '../types';

export function createRecentPlayedActions(library:Readonly<Ref<LibraryService | undefined>>) {
  const recentPlayedTracks = ref<Track[]>([]);
  watch(library, (service, _previous, cleanup) => {
    const sync = () => { recentPlayedTracks.value = service?.state.getSnapshot().recent ?? []; };
    if (service) cleanup(service.state.subscribe(sync)); sync();
  }, { immediate: true, flush: 'sync' });
  let active = true;
  onScopeDispose(() => { active = false; });
  let pending: Promise<void> = Promise.resolve();
  function reloadRecentlyPlayed() {
    const service = library.value;
    if (!active || !service) return Promise.resolve();
    const operation = pending.then(async () => {
      if (!active || library.value !== service) return;
      await service.state.refresh();
    }).catch(err => {
      if (active && library.value === service) throw err;
    });
    pending = operation.catch(() => {});
    return operation;
  }
  return { recentPlayedTracks, reloadRecentlyPlayed };
}
