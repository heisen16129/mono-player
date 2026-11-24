import { computed,onScopeDispose,shallowRef,type Ref } from 'vue';
import type {CoreLibrary} from '../../../packages/plugin-contracts/src/library';
import type { Track, UserPlaylist } from '../../types/music';
import { getErrorMessage } from '../../utils/error';

export function createPlayerPlaylistActions({ error,library }: { error: Ref<string | null>;library:Readonly<Ref<CoreLibrary | undefined>> }) {
  let active = true;
  onScopeDispose(() => { active = false; });
  const saved = shallowRef<UserPlaylist[]>([]);
  let pending: Promise<unknown> = Promise.resolve();
  const playlists = computed(() => saved.value);

  function reloadPlaylists() {
    const provider = library.value;
    if (!active || !provider) return Promise.resolve();
    const operation = pending.then(async () => {
      if (!active || library.value !== provider) return;
      const next = await provider.playlists();
      if (active && library.value === provider) saved.value = next;
    }).catch(err => {
      if (active && library.value === provider) throw err;
    });
    pending = operation.catch(() => {});
    return operation;
  }

  function mutate(action: (service:CoreLibrary) => Promise<UserPlaylist[]>) {
    const provider = library.value;
    if (!active || !provider) return Promise.resolve(false);
    const operation = pending.then(async () => {
      if (!active || library.value !== provider) return false;
      const next = await action(provider);
      if (!active || library.value !== provider) return false;
      saved.value = next;
      return true;
    }).catch(err => {
      if (active && library.value === provider) error.value = getErrorMessage(err);
      return false;
    });
    pending = operation;
    return operation;
  }

  return {
    playlists, reloadPlaylists,
    createPlaylist: (name: string, initialTracks: Track[] = [], cover?: string | null) => mutate(service => service.createPlaylist(name, initialTracks, cover)),
    renamePlaylist: (id: string, name: string) => mutate(service => service.renamePlaylist(id, name)),
    updatePlaylistCover: (id: string, cover: string | null) => mutate(service => service.updatePlaylistCover(id, cover)),
    deletePlaylist: (id: string) => mutate(service => service.deletePlaylist(id)),
    addTrackToPlaylist: (track: Track, id: string) => mutate(service => service.editPlaylistTracks(id, [track], true)),
    removeTrackFromPlaylist: (track: Track, id: string) => mutate(service => service.editPlaylistTracks(id, [track], false)),
  };
}
