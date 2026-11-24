import { useTrackCoverService } from './useTrackCoverService';
import { onScopeDispose, type Ref, type ShallowRef } from 'vue';
import type { AppContextMenusService } from '../types/appContextMenus';
import type { AppPlaylistDialogsService } from '../types/appDialogs';
import type { TrackInfoService } from '../../packages/plugin-contracts/src/track-info';

import { useContextMenus } from './useContextMenus';
import { usePlaylistDialogs } from './usePlaylistDialogs';
import type {RustQueueSnapshot} from '../services/playerBackend';
import type { usePlayerStore } from '../stores/player';
import type { Track, UserPlaylist } from '../types/music';
import { getErrorMessage } from '../utils/error';
import { filePathToArtworkUrl } from '../utils/artwork';

type PlayerStore = ReturnType<typeof usePlayerStore>;

interface PlaylistActionsOptions {
  trackInfo: ShallowRef<TrackInfoService | undefined>;
  playlistDialogs: ShallowRef<AppPlaylistDialogsService | undefined>;
  contextMenus: ShallowRef<AppContextMenusService | undefined>;
  activePlaylistId: Ref<string | null>;
  onQueueSnapshot?: (snapshot: RustQueueSnapshot) => void;
  openLibraryView: () => void;
  player: PlayerStore;
}

export function usePlaylistActions({ trackInfo, playlistDialogs, contextMenus, activePlaylistId, onQueueSnapshot, openLibraryView, player }: PlaylistActionsOptions) {
  const { cropCoverImage, openTrackInFolder } = useTrackCoverService(trackInfo);
  const {
    addToPlaylistTrack,
    closeAddToPlaylistDialog,
    closeCreatePlaylistDialog,
    closePlaylistCoverCropDialog,
    editingPlaylistId,
    isPlaylistDialogOpen,
    newPlaylistCover,
    newPlaylistName,
    playlistCoverCropImagePath,
    isSavingPlaylistCoverCrop,
    openAddToPlaylistDialog: openAddToPlaylistDialogState,
    openCreatePlaylistDialog: openCreatePlaylistDialogState,
    openCreatePlaylistFromAddDialog,
    openRenamePlaylistDialog,
  } = usePlaylistDialogs(playlistDialogs);
  const {
    closeContextMenus,
    closePlaylistContextMenu,
    closeTrackContextMenu,
    openPlaylistContextMenu,
    openTrackContextMenu,
    playlistContextMenu,
    trackContextMenu,
  } = useContextMenus(contextMenus);
  let active = true;
  onScopeDispose(() => { active = false; });
  function captureDialog() {
    const provider = playlistDialogs.value, snapshot = provider?.getSnapshot();
    return { provider, snapshot, current: () => {
      if(!active || !provider || playlistDialogs.value!==provider || !snapshot)return false;
      const next=provider.getSnapshot();
      return next.session===snapshot.session && next.isPlaylistDialogOpen===snapshot.isPlaylistDialogOpen
        && next.editingPlaylistId===snapshot.editingPlaylistId && next.newPlaylistName===snapshot.newPlaylistName
        && next.newPlaylistCover===snapshot.newPlaylistCover && next.addToPlaylistTrack===snapshot.addToPlaylistTrack
        && next.isSavingPlaylistCoverCrop===snapshot.isSavingPlaylistCoverCrop;
    } };
  }

  function tracksForPlaylist(playlist: UserPlaylist) {
    return playlist.tracks ?? [];
  }

  function openCreatePlaylistDialog() {
    closePlaylistContextMenu();
    openCreatePlaylistDialogState();
  }

  async function confirmCreatePlaylist() {
    const { snapshot, current } = captureDialog();
    if (!current() || !snapshot?.isPlaylistDialogOpen || snapshot.isSavingPlaylistCoverCrop) return;
    const name = snapshot.newPlaylistName.trim();
    if (!name) return;

    if (snapshot.editingPlaylistId) {
      if (!await player.renamePlaylist(snapshot.editingPlaylistId, name) || !current()) {
        return;
      }
      closeCreatePlaylistDialog();
      return;
    }

    const playlistTracks = snapshot.addToPlaylistTrack ? [snapshot.addToPlaylistTrack] : [];
    if (!await player.createPlaylist(name, playlistTracks, snapshot.newPlaylistCover) || !current()) {
      return;
    }
    closeCreatePlaylistDialog();
    closeAddToPlaylistDialog();
  }

  function openAddToPlaylistDialog(track: Track) {
    openAddToPlaylistDialogState(track);
    closeTrackContextMenu();
  }

  function chooseCover(targetId: string | null) {
    const provider = playlistDialogs.value;
    if (!active || !provider) return;
    const cover = targetId === null ? provider.getSnapshot().newPlaylistCover : player.playlists.find(item => item.id === targetId)?.cover;
    provider.openCrop?.(cover ?? '', targetId);
  }

  const choosePlaylistCover = () => chooseCover(null);
  const chooseExistingPlaylistCover = (playlistId: string) => chooseCover(playlistId);

  async function savePlaylistCoverCrop(payload: { x: number; y: number; size: number; imageDataUrl?: string }) {
    const provider = playlistDialogs.value;
    if (!active || !provider) return;
    const operation = provider.beginCropSave();
    if (!operation) return;
    const current = () => active && playlistDialogs.value === provider && provider.isCropSaveCurrent(operation);
    try {
      if (!current()) return;
      const cropped = await cropCoverImage({ imagePath: operation.imagePath, ...payload });
      if (!current()) return;
      const cover = filePathToArtworkUrl(cropped.path);
      if (operation.targetId !== null) {
        if (!await player.updatePlaylistCover(operation.targetId, cover) || !current()) return;
      }
      provider.completeCropSave(operation, cover);
    } catch (error) {
      if (current()) player.error = getErrorMessage(error);
    } finally {
      provider.endCropSave(operation);
    }
  }

  function clearPlaylistCover() {
    newPlaylistCover.value = null;
  }

  function startRenamePlaylist(playlist: UserPlaylist) {
    closePlaylistContextMenu();
    openRenamePlaylistDialog(playlist);
  }

  async function deletePlaylist(playlist: UserPlaylist) {
    const deletedActivePlaylist = activePlaylistId.value === playlist.id;
    if (await player.deletePlaylist(playlist.id) && deletedActivePlaylist) {
      openLibraryView();
    }
    closePlaylistContextMenu();
  }

  async function queueTrackNext(track: Track) {
    if (track.path) {
      try {
        onQueueSnapshot?.(await player.requirePlayback().insertNext(track));
      } catch (err) {
        player.error = getErrorMessage(err);
      }
    }
    closeTrackContextMenu();
  }

  async function queueTrackLast(track: Track) {
    if (track.path) {
      try {
        onQueueSnapshot?.(await player.requirePlayback().append(track));
      } catch (err) {
        player.error = getErrorMessage(err);
      }
    }
    closeTrackContextMenu();
  }

  async function addTrackToPlaylist(track: Track, playlist: UserPlaylist) {
    const { current } = captureDialog();
    if (!current()) return;
    if (!await player.addTrackToPlaylist(track, playlist.id)) return;
    if (!current()) return;
    closeTrackContextMenu();
    closeAddToPlaylistDialog();
  }

  async function removeTrackFromActivePlaylist(track: Track) {
    if (!activePlaylistId.value) {
      closeTrackContextMenu();
      return;
    }

    if (!await player.removeTrackFromPlaylist(track, activePlaylistId.value)) return;
    closeTrackContextMenu();
  }

  async function openTrackFolder(track: Track) {
    if (!track.path || !trackInfo.value) {
      closeTrackContextMenu();
      return;
    }

    try {
      await openTrackInFolder(track.path);
    } catch (err) {
      player.error = getErrorMessage(err);
    } finally {
      closeTrackContextMenu();
    }
  }

  return {
    addToPlaylistTrack,
    addTrackToPlaylist,
    chooseExistingPlaylistCover,
    choosePlaylistCover,
    clearPlaylistCover,
    closeAddToPlaylistDialog,
    closeContextMenus,
    closeCreatePlaylistDialog,
    closePlaylistCoverCropDialog,
    confirmCreatePlaylist,
    deletePlaylist,
    editingPlaylistId,
    isSavingPlaylistCoverCrop,
    isPlaylistDialogOpen,
    newPlaylistCover,
    newPlaylistName,
    openAddToPlaylistDialog,
    openCreatePlaylistDialog,
    openCreatePlaylistFromAddDialog,
    openPlaylistContextMenu,
    openTrackContextMenu,
    openTrackFolder,
    playlistContextMenu,
    playlistCoverCropImagePath,
    queueTrackLast,
    queueTrackNext,
    removeTrackFromActivePlaylist,
    savePlaylistCoverCrop,
    startRenamePlaylist,
    trackContextMenu,
    tracksForPlaylist,
  };
}
