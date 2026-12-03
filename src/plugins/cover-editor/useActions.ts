import { onScopeDispose } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import { useNotifications } from '../notifications/composables/useNotifications';
import type { AppTrackDialogsService } from '../../types/appDialogs';
import type { Track } from '../../types/music';
import { normalizePath } from '../../utils/path';
import { getErrorMessage } from '../../utils/error';
import type {} from '../playback';
import type {} from '../track-info';

export function useCoverActions(service: AppTrackDialogsService) {
  const ctx = usePluginContext(), info = ctx['mono.track-info'], playback = ctx['mono.playback'];
  const { notify } = useNotifications();
  let active = true, flushing = false;
  const pending = new Map<string, { track: Track; coverPath: string }>();
  let stop: (() => void) | undefined;
  async function flush() {
    if (!active || flushing || !pending.size) return;
    flushing = true;
    try {
      const state = await playback.readState();
      if (!active) return;
      for (const [key, value] of pending) {
        if (state.isPlaying && normalizePath(state.currentPath ?? '') === key) continue;
        await info.updateCover({ trackId: value.track.id, path: value.track.path, coverPath: value.coverPath, embedMetadata: true });
        if (!active) return;
        if (pending.get(key) === value) pending.delete(key);
      }
    } catch (error) { if (active) notify(`封面写入失败：${getErrorMessage(error)}`); }
    finally { flushing = false; }
  }
  playback.on('state', () => { void flush(); }).then(unlisten => {
    if (active) stop = unlisten; else unlisten();
  }).catch(error => { if (active) notify(getErrorMessage(error)); });
  onScopeDispose(() => { active = false; stop?.(); pending.clear(); });

  async function chooseImage() {
    if (!active) return;
    const selection = service.beginCoverSelection();
    if (!selection) return;
    try {
      const path = await service.selectCoverFile();
      if (active && path && service.isCoverSelectionCurrent(selection)) service.acceptCoverSelection(selection, path);
    } catch (error) {
      if (active && service.isCoverSelectionCurrent(selection)) notify(`封面更新失败：${getErrorMessage(error)}`);
    }
  }
  async function save({ imageDataUrl, x, y, size }: { imageDataUrl?: string; x: number; y: number; size: number }) {
    if (!active) return;
    const operation = service.beginCoverSave();
    if (!operation) return;
    const current = () => active && service.isCoverSaveCurrent(operation);
    try {
      const cropped = await info.cropCover(imageDataUrl === undefined
        ? { imagePath: operation.imagePath, x, y, size } : { imageDataUrl, x, y, size });
      if (!current()) return;
      const state = await playback.readState();
      if (!current()) return;
      const key = normalizePath(operation.track.path);
      const embedMetadata = !(state.isPlaying && normalizePath(state.currentPath ?? '') === key);
      await info.updateCover({ trackId: operation.track.id, path: operation.track.path, coverPath: cropped.path, embedMetadata });
      if (!active) return;
      if (!embedMetadata) { pending.set(key, { track: operation.track, coverPath: cropped.path }); void flush(); }
      else pending.delete(key);
      if (current() && service.completeCoverSave(operation)) notify('封面已更新', 'success');
    } catch (error) { if (current()) notify(`封面更新失败：${getErrorMessage(error)}`); }
    finally { service.endCoverSave(operation); }
  }
  return { chooseImage, save };
}
