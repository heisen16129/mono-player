import { onScopeDispose } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
import type {} from '../edit-dialog';
import type { AppPlaylistDialogsService } from '../../../types/appDialogs';
import { usePlayerStore } from '../../../stores/player';
import type { Track, UserPlaylist } from '../../../types/music';

export function useAddToPlaylistActions(service: AppPlaylistDialogsService) {
  const ctx = usePluginContext(), player = usePlayerStore();
  let active = true, saving = false;
  onScopeDispose(() => { active = false; });
  async function add(track: Track, playlist: UserPlaylist) {
    const snapshot = service.getSnapshot();
    if (!active || saving || snapshot.addToPlaylistTrack !== track) return;
    saving = true;
    try {
      if (await player.addTrackToPlaylist(track, playlist.id) && active && service.getSnapshot() === snapshot) service.closeAdd();
    } finally { saving = false; }
  }
  function create() { ctx['mono.playlist.edit.dialog.state'].openCreate(); }
  return { add, create };
}
