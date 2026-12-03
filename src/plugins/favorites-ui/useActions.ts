import { usePlayerStore } from '../../stores/player';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../navigation';
import type {} from '../track-context-menu';
import type { Track } from '../../types/music';
import { queueSourceKey } from '../playback/utils/queueSource';
import { getErrorMessage } from '../../utils/error';

export function useFavoriteActions() {
  const player = usePlayerStore();
  const ctx = usePluginContext();
  async function toggle(track: Track | null) {
    const favorite = await player.toggleFavorite(track);
    const state = ctx.get('mono.navigation')?.getSnapshot();
    if (track && favorite === false && state?.activeCollection === 'favorites' && !state.activePlaylistId) {
      try { await player.requirePlayback().remove(queueSourceKey(track)); }
      catch (error) { player.error = getErrorMessage(error); }
    }
  }
  async function add(track: Track) {
    await player.addFavoriteTrack(track);
    ctx.get('mono.track-context-menu')?.close();
  }
  return { toggle, add };
}
