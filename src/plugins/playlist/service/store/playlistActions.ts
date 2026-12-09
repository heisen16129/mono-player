import { computed,onScopeDispose,shallowRef,watch,type Ref } from 'vue';
import type { PlaylistService } from '../types';
import type { Track, UserPlaylist } from '../../../../types/music';
import { getErrorMessage } from '../../../../utils/error';

export function createPlayerPlaylistActions({ error,playlistService }: { error: Ref<string | null>;playlistService:Readonly<Ref<PlaylistService | undefined>> }) {
  let active = true;
  onScopeDispose(() => { active = false; });
  const saved = shallowRef<UserPlaylist[]>([]);
  let pending: Promise<unknown> = Promise.resolve();
  const playlists = computed(() => saved.value);
  watch(playlistService, (service, _previous, cleanup) => {
    const sync = () => { saved.value = service?.state.getSnapshot() ?? []; };
    if (service) cleanup(service.state.subscribe(sync)); sync();
  }, { immediate: true, flush: 'sync' });

  function reloadPlaylists() {
    const provider = playlistService.value;
    if (!active || !provider) return Promise.resolve();
    const operation = pending.then(async () => {
      if (!active || playlistService.value !== provider) return;
      await provider.state.refresh();
    }).catch(err => {
      if (active && playlistService.value === provider) throw err;
    });
    pending = operation.catch(() => {});
    return operation;
  }

  function mutate(action: (service:PlaylistService) => Promise<UserPlaylist[]>) {
    const provider = playlistService.value;
    if (!active || !provider) return Promise.resolve(false);
    const operation = pending.then(async () => {
      if (!active || playlistService.value !== provider) return false;
      await action(provider);
      if (!active || playlistService.value !== provider) return false;
      return true;
    }).catch(err => {
      if (active && playlistService.value === provider) error.value = getErrorMessage(err);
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
