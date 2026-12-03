import { onScopeDispose } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../add-to-playlist-dialog';
import type {} from '../playlist-cover-crop';
import type { AppPlaylistDialogsService } from '../../types/appDialogs';
import { usePlayerStore } from '../../stores/player';

export function usePlaylistDialogActions(service: AppPlaylistDialogsService) {
  const ctx = usePluginContext(), player = usePlayerStore();
  let active = true, saving = false;
  onScopeDispose(() => { active = false; });
  async function confirm() {
    const snapshot = service.getSnapshot(), name = snapshot.newPlaylistName.trim();
    const crop = ctx.get('mono.playlist-cover-crop.state');
    if (!active || saving || !snapshot.isPlaylistDialogOpen || !name || crop?.getSnapshot().isSavingPlaylistCoverCrop) return;
    const adding = ctx.get('mono.add-to-playlist-dialog.state'), addSnapshot = adding?.getSnapshot();
    const cropSnapshot = crop?.getSnapshot();
    const current = () => active && service.getSnapshot() === snapshot
      && adding?.getSnapshot() === addSnapshot && crop?.getSnapshot() === cropSnapshot;
    saving = true;
    try {
      if (snapshot.editingPlaylistId) {
        if (await player.renamePlaylist(snapshot.editingPlaylistId, name) && current()) service.closeCreate();
      } else {
        const tracks = addSnapshot?.addToPlaylistTrack ? [addSnapshot.addToPlaylistTrack] : [];
        if (!await player.createPlaylist(name, tracks, snapshot.newPlaylistCover) || !current()) return;
        service.closeCreate();
        if (adding?.getSnapshot() === addSnapshot) adding?.closeAdd();
      }
    } finally { saving = false; }
  }
  function chooseCover() {
    const snapshot = service.getSnapshot();
    ctx.get('mono.playlist-cover-crop.state')?.openCrop?.(snapshot.newPlaylistCover ?? '', null);
  }
  return { confirm, chooseCover };
}
