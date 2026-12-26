import { onScopeDispose } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
import type {} from '../../track-info';
import type {} from '../edit-dialog';
import type { AppPlaylistDialogsService } from '../../../types/appDialogs';
import { usePlayerStore } from '../../../stores/player';
import { filePathToArtworkUrl } from '../../../platform/images';
import { getErrorMessage } from '../../../utils/error';

export function usePlaylistCoverSave(service: AppPlaylistDialogsService) {
  const ctx = usePluginContext(), player = usePlayerStore();
  let active = true;
  onScopeDispose(() => { active = false; });
  return async (payload: { x: number; y: number; size: number; imageDataUrl?: string }) => {
    const operation = service.beginCropSave();
    if (!operation) return;
    const draft = ctx.get('mono.playlist.edit.dialog.state');
    const session = draft?.getSnapshot().session;
    const current = () => active && service.isCropSaveCurrent(operation);
    try {
      const info = ctx['mono.track-info'];
      const { x, y, size, imageDataUrl } = payload;
      const request = imageDataUrl === undefined ? { imagePath: operation.imagePath, x, y, size } : { imageDataUrl, x, y, size };
      const cropped = await info.cropCover(request);
      if (!current()) return;
      const cover = filePathToArtworkUrl(cropped.path);
      if (operation.targetId !== null && (!await player.updatePlaylistCover(operation.targetId, cover) || !current())) return;
      if (service.completeCropSave(operation, cover) && operation.targetId === null && ctx.get('mono.playlist.edit.dialog.state') === draft && draft?.getSnapshot().session === session) {
        draft?.updateDraft({ newPlaylistCover: cover });
      }
    } catch (error) { if (current()) player.error = getErrorMessage(error); }
    finally { if (active) service.endCropSave(operation); }
  };
}
