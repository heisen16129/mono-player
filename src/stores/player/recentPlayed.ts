import { onScopeDispose,ref,type Ref } from 'vue';
import type { Track } from '../../types/music';
import type {CoreLibrary} from '../../../packages/plugin-contracts/src/library';

export function createRecentPlayedActions(library:Readonly<Ref<CoreLibrary | undefined>>) {
  const recentPlayedTracks = ref<Track[]>([]);
  let active = true;
  onScopeDispose(() => { active = false; });
  let pending: Promise<void> = Promise.resolve();
  function reloadRecentlyPlayed() {
    const service = library.value;
    if (!active || !service) return Promise.resolve();
    const operation = pending.then(async () => {
      if (!active || library.value !== service) return;
      const tracks = await service.recent();
      if (active && library.value === service) recentPlayedTracks.value = tracks;
    }).catch(err => {
      if (active && library.value === service) throw err;
    });
    pending = operation.catch(() => {});
    return operation;
  }
  return { recentPlayedTracks, reloadRecentlyPlayed };
}
