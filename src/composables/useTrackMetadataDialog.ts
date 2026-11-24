import { useTrackCoverService } from './useTrackCoverService';
import { onScopeDispose, watch, type Ref, type ShallowRef } from 'vue';
import type { AppTrackDialogsService } from '../types/appDialogs';
import { useTrackDialogState } from '../plugins/track-metadata/useDialogState';

import { useCoverCropDialog } from './useCoverCropDialog';
import type { TrackMetadataFormValue } from './useTrackMetadataForm';
import type { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import { getErrorMessage } from '../utils/error';
import { normalizePath } from '../utils/path';

import type { TrackInfoService } from '../../packages/plugin-contracts/src/track-info';

type PlayerStore = ReturnType<typeof usePlayerStore>;

interface TrackMetadataDialogOptions {
  trackInfo: ShallowRef<TrackInfoService | undefined>;
  dialogs: ShallowRef<AppTrackDialogsService | undefined>;
  canChangeTrackCover: Ref<boolean>;
  canEditTrackMetadata: Ref<boolean>;
  canRefreshTrackDuration: Ref<boolean>;
  closeContextMenus: () => void;
  currentPlaybackTrack: Ref<Track | null>;
  isAudioPlaying: Ref<boolean>;
  onlineActiveTrack: Ref<Track | null>;
  player: PlayerStore;
  rustPlaybackQueue: Ref<Track[]>;
  selectedTrack: Ref<Track | null>;
  showToast: (message: string, variant?: 'success' | 'error') => void;
}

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

function isRemoteTrack(track: Track) {
  return track.path.startsWith('plugin://') || /^https?:\/\//i.test(track.path);
}

function patchTrackMetadata(
  track: Track,
  trackId: number,
  patch: Pick<Track, 'title' | 'artist' | 'album'> & { year?: number | null; genre?: string | null; trackNumber?: number | null },
): Track {
  return track.id === trackId ? { ...track, ...patch } : track;
}

function patchTrackDuration(track: Track, trackId: number, duration: number): Track {
  return track.id === trackId ? { ...track, duration } : track;
}

export function useTrackMetadataDialog({
  trackInfo,
  dialogs,
  canChangeTrackCover,
  canEditTrackMetadata,
  canRefreshTrackDuration,
  closeContextMenus,
  currentPlaybackTrack,
  isAudioPlaying,
  onlineActiveTrack,
  player,
  rustPlaybackQueue,
  selectedTrack,
  showToast,
}: TrackMetadataDialogOptions) {
  const { readTrackCoverOriginal, updateTrackCover } = useTrackCoverService(trackInfo);
  const { metadataEditingTrack, isSavingTrackMetadata, trackMetadataError } = useTrackDialogState(() => dialogs.value);
  let active = true;
  onScopeDispose(() => { active = false; });
  const pendingCoverEmbeds = new Map<string, { coverPath: string; track: Track }>();

  const coverCropDialog = useCoverCropDialog({
    trackInfo,
    dialogs,
    isTrackPlaying,
    queueTrackCoverEmbed,
    showToast,
  });

  function requireTrackInfo() {
    const service = trackInfo.value;
    if (!service) throw new Error('歌曲信息插件未启用。');
    return service;
  }

  function isTrackPlaying(track: Track) {
    const current = currentPlaybackTrack.value;
    return Boolean(isAudioPlaying.value && current && (current.id === track.id || normalizePath(current.path) === normalizePath(track.path)));
  }

  function queueTrackCoverEmbed(track: Track, coverPath: string) {
    pendingCoverEmbeds.set(normalizePath(track.path), { coverPath, track });
  }

  async function flushPendingCoverEmbeds() {
    for (const [key, pending] of [...pendingCoverEmbeds]) {
      if (isTrackPlaying(pending.track)) continue;
      pendingCoverEmbeds.delete(key);
      try {
        await updateTrackCover({ trackId: pending.track.id, path: pending.track.path, coverPath: pending.coverPath, embedMetadata: true });
      } catch (error) {
        pendingCoverEmbeds.set(key, pending);
        break;
      }
    }
  }

  watch([currentPlaybackTrack, isAudioPlaying], () => {
    void flushPendingCoverEmbeds();
  });

  function applyTrackDurationUpdate(trackId: number, duration: number) {
    const patch = (track: Track) => patchTrackDuration(track, trackId, duration);

    player.tracks = player.tracks.map(patch);
    player.queue = player.queue.map(patch);
    rustPlaybackQueue.value = rustPlaybackQueue.value.map(patch);

    if (player.currentTrack?.id === trackId) {
      player.setCurrentTrack(patch(player.currentTrack));
    }
    if (currentPlaybackTrack.value?.id === trackId) {
      currentPlaybackTrack.value = patch(currentPlaybackTrack.value);
    }
    if (selectedTrack.value?.id === trackId) {
      selectedTrack.value = patch(selectedTrack.value);
    }
  }

  function applyTrackMetadataUpdate(
    trackId: number,
    patchValue: Pick<Track, 'title' | 'artist' | 'album'> & { year?: number | null; genre?: string | null; trackNumber?: number | null },
  ) {
    const patch = (track: Track) => patchTrackMetadata(track, trackId, patchValue);

    player.tracks = player.tracks.map(patch);
    player.queue = player.queue.map(patch);
    rustPlaybackQueue.value = rustPlaybackQueue.value.map(patch);

    if (player.currentTrack?.id === trackId) {
      player.setCurrentTrack(patch(player.currentTrack));
    }
    if (currentPlaybackTrack.value?.id === trackId) {
      currentPlaybackTrack.value = patch(currentPlaybackTrack.value);
    }
    if (selectedTrack.value?.id === trackId) {
      selectedTrack.value = patch(selectedTrack.value);
    }
    if (onlineActiveTrack.value?.id === trackId) {
      onlineActiveTrack.value = patch(onlineActiveTrack.value);
    }
  }

  function openTrackMetadataDialog(track: Track) {
    if (!active || !trackInfo.value || !dialogs.value || !canEditTrackMetadata.value || isRemoteTrack(track)) return;
    dialogs.value.openMetadata(track);
    closeContextMenus();
  }

  function closeTrackMetadataDialog() {
    if (active) dialogs.value?.closeMetadata();
  }

  async function saveTrackMetadata(value: TrackMetadataFormValue) {
    const provider = dialogs.value;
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
    const current = () => active && dialogs.value === provider && provider.isMetadataSaveCurrent(operation);

    try {
      if (!current()) return;
      const result = await requireTrackInfo().updateMetadata({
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
      applyTrackMetadataUpdate(track.id, {
        title: result.title,
        artist: result.artist,
        album: result.album,
        year: result.year,
        genre: result.genre,
        trackNumber: result.trackNumber,
      });
      if (current() && provider.completeMetadataSave(operation)) showToast('元数据已更新', 'success');
    } catch (error) {
      const message = getErrorMessage(error);
      if (current()) showToast(`元数据更新失败：${message}`);
    } finally {
      provider.endMetadataSave(operation);
    }
  }

  async function changeTrackCover(track: Track) {
    const provider = dialogs.value;
    if (!active || !provider || !canChangeTrackCover.value || isRemoteTrack(track)) return;
    closeContextMenus();
    provider.openCover(track);
    const selection = provider.beginCoverSelection();
    if (!selection) return;
    const current = () => active && dialogs.value === provider && provider.isCoverSelectionCurrent(selection);
    const session = provider.getSnapshot().coverSession;
    const sameDialog = () => active && dialogs.value === provider && provider.getSnapshot().coverSession === session;
    const fallback = async () => {
      const selected = await chooseCoverImage(provider);
      if (selected === false && sameDialog() && !provider.getSnapshot().coverCropImagePath) provider.closeCover();
    };
    try {
      const originalPath = await readTrackCoverOriginal(selection.track.path);
      if (!current()) return;
      if (originalPath) {
        provider.acceptCoverSelection(selection, originalPath);
        return;
      }
      await fallback();
    } catch (error) {
      if (!current()) return;
      showToast(`读取原始封面失败：${getErrorMessage(error)}`);
      await fallback();
    }
  }

  async function chooseCoverImage(provider: AppTrackDialogsService): Promise<boolean | null> {
    if (!active || dialogs.value !== provider) return null;
    const selection = provider.beginCoverSelection();
    if (!selection) return null;
    const current = () => active && dialogs.value === provider && provider.isCoverSelectionCurrent(selection);
    try {
      const selected = await provider.selectCoverFile();
      if (!current()) return null;
      if (typeof selected !== 'string') return false;
      return provider.acceptCoverSelection(selection, selected);
    } catch (error) {
      const message = getErrorMessage(error);
      if (!current()) return null;
      showToast(`封面更新失败：${message}`); return false;
    }
  }

  async function chooseTrackCoverImage() {
    const provider = dialogs.value;
    return provider ? (await chooseCoverImage(provider)) === true : false;
  }

  async function refreshLocalTrackDuration(track: Track) {
    if (!canRefreshTrackDuration.value || isRemoteTrack(track)) return;
    closeContextMenus();

    try {
      const result = await requireTrackInfo().refreshDuration({ id: track.id, path: track.path });
      applyTrackDurationUpdate(track.id, result.duration);
      showToast('歌曲时长已更新', 'success');
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(`读取歌曲时长失败：${message}`);
    }
  }

  return {
    changeTrackCover,
    chooseTrackCoverImage,
    closeCoverCropDialog: coverCropDialog.closeCoverCropDialog,
    closeTrackMetadataDialog,
    coverCropImagePath: coverCropDialog.coverCropImagePath,
    coverCropTrack: coverCropDialog.coverCropTrack,
    isSavingCoverCrop: coverCropDialog.isSavingCoverCrop,
    isSavingTrackMetadata,
    metadataEditingTrack,
    openTrackMetadataDialog,
    refreshLocalTrackDuration,
    saveCoverCrop: coverCropDialog.saveCoverCrop,
    saveTrackMetadata,
    trackMetadataError,
  };
}
