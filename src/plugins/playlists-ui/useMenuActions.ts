import type {} from '../downloads-ui/menu';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../add-to-playlist-dialog';
import type {} from '../track-context-menu';
import type {} from '../playlist-dialog';
import type {} from '../playlist-context-menu';
import type {} from '../navigation';
import { usePlayerStore } from '../../stores/player';
import type { Track, UserPlaylist } from '../../types/music';

export function usePlaylistMenuActions() {
  const ctx = usePluginContext();
  const player = usePlayerStore();
  function add(track: Track) {
    ctx.get('mono.downloads-ui.menu')?.close();
    ctx['mono.add-to-playlist-dialog.state'].openAdd(track);
    ctx['mono.track-context-menu'].close();
  }
  async function remove(track: Track, playlistId?: string | null) {
    if (playlistId && !await player.removeTrackFromPlaylist(track, playlistId)) return;
    ctx['mono.track-context-menu'].close();
  }
  function create() {
    ctx['mono.playlist-context-menu'].close();
    ctx['mono.playlist-dialog.state'].openCreate();
  }
  function rename(playlist: UserPlaylist) {
    ctx['mono.playlist-context-menu'].close();
    ctx['mono.playlist-dialog.state'].openRename(playlist);
  }
  async function deletePlaylist(playlist: UserPlaylist) {
    const menu = ctx['mono.playlist-context-menu'], snapshot = menu.getSnapshot();
    if (await player.deletePlaylist(playlist.id) && ctx['mono.navigation'].getSnapshot().activePlaylistId === playlist.id) {
      ctx['mono.navigation'].openLibraryView();
    }
    if (menu.getSnapshot() === snapshot) menu.close();
  }
  return { add, remove, create, rename, deletePlaylist };
}
