import { onScopeDispose } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import { useNotifications } from '../notifications/composables/useNotifications';
import { getErrorMessage } from '../../utils/error';
import type { AppTrackDialogsService } from '../../types/appDialogs';
import type { TrackMetadataFormValue } from './composables/useTrackMetadataForm';
import type {} from '../track-info';

function normalizeMetadataText(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parseOptionalPositiveInteger(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

function parseOptionalYear(value: string) {
  const parsed = parseOptionalPositiveInteger(value);
  if (parsed === null) return null;
  return parsed >= 1000 && parsed <= 9999 ? parsed : null;
}

export function useMetadataSave(service: AppTrackDialogsService) {
  const ctx = usePluginContext();
  const { notify } = useNotifications();
  let active = true;
  onScopeDispose(() => { active = false; });
  async function saveTrackMetadata(value: TrackMetadataFormValue) {
    const provider = service;
    if (!active || !provider || provider.getSnapshot().isSavingTrackMetadata || !provider.getSnapshot().metadataEditingTrack) return;

    const title = value.title.trim();
    if (!title) {
      provider.setMetadataError('歌名不能为空。');
      return;
    }

    const artist = normalizeMetadataText(value.artist);
    const album = normalizeMetadataText(value.album);
    const year = parseOptionalYear(value.year);
    const genre = normalizeMetadataText(value.genre);
    const trackNumber = parseOptionalPositiveInteger(value.trackNumber);
    const operation = provider.beginMetadataSave();
    if (!operation) return;
    const track = operation.track;
    const current = () => active && provider.isMetadataSaveCurrent(operation);

    try {
      if (!current()) return;
      await ctx['mono.track-info'].updateMetadata({
        id: track.id,
        path: track.path,
        title,
        artist,
        album,
        year,
        genre,
        trackNumber,
      });

      if (!active) return;
      if (current() && provider.completeMetadataSave(operation)) notify('元数据已更新', 'success');
    } catch (error) {
      const message = getErrorMessage(error);
      if (current()) notify(`元数据更新失败：${message}`);
    } finally {
      provider.endMetadataSave(operation);
    }
  }

  return { saveTrackMetadata };
}
