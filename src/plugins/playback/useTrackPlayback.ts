import { inject, onScopeDispose, ref } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';
import type { PlaybackQueueEntry, QueueOrigin } from '../../../packages/plugin-contracts/src/playback';
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { isPlaybackRequestReplacedError, normalizePlaybackErrorMessage } from './utils/playback';
import { beginPreparingPlayback, clearPreparingPlayback } from './preparing';
import { DOWNLOADS_SERVICE } from '../../plugin-host/ui/context';

function matchesQueueSample(tracks: readonly Track[], queued: readonly PlaybackQueueEntry[] | undefined) {
  const count = tracks.length;
  if (!queued || queued.length !== count) return false;
  const matchesAt = (index: number) => {
    const track = tracks[index], entry = queued[index];
    if (typeof entry === 'number') return track.id === entry && !track.sourceProviderId;
    return track.id === entry.id && (track.sourceProviderId && track.sourceId
      ? track.sourceProviderId === entry.sourceProviderId && track.sourceId === entry.sourceId
      : track.path === entry.path);
  };
  const checked = new Set([0, 1, count - 1, count - 2, Math.floor(count / 2)]
    .filter(index => index >= 0 && index < count));
  for (const index of checked) {
    if (!matchesAt(index)) return false;
  }
  for (let sample = 0; sample < 2 && checked.size < count; sample++) {
    let index = Math.floor(Math.random() * (count - checked.size));
    for (const used of [...checked].sort((a, b) => a - b)) {
      if (used > index) break;
      index++;
    }
    if (!matchesAt(index)) return false;
    checked.add(index);
  }
  return true;
}

export function useTrackPlayback(getTracks: () => Track[], getOrigin?: () => QueueOrigin | undefined) {
  const player = usePlayerStore(), error = ref<string | null>(null);
  const downloadsService = inject(DOWNLOADS_SERVICE, undefined);
  let active = true, revision = 0;
  onScopeDispose(() => { active = false; revision++; });
  async function play(track: Track | null = null) {
    if (!active) return;
    const request = ++revision;
    error.value = null;
    player.error = null;
    try {
      const origin = getOrigin?.();
      if (origin) {
        const { query, ...source } = origin;
        if (track) beginPreparingPlayback(track);
        if (source.type === 'downloads') {
          const downloads = downloadsService?.value;
          if (!downloads) throw new Error('Downloads service is unavailable');
          await downloads.play({ source, track: track ?? undefined, query });
        } else if (source.type === 'favorites') {
          const favorites = player.getFavoriteService();
          if (!favorites) throw new Error('Favorite service is unavailable');
          await favorites.play({ source, track: track ?? undefined, query });
        } else if (source.type === 'playlist') {
          const playlist = player.getPlaylistService();
          if (!playlist) throw new Error('Playlist service is unavailable');
          await playlist.play({ source, track: track ?? undefined, query });
        } else {
          const library = player.getLibraryService();
          if (!library) throw new Error('Library service is unavailable');
          await library.play({ source, track: track ?? undefined, query });
        }
        return;
      }
      const tracks = getTracks();
      const playback = player.requirePlayback();
      let selected = track;
      if (!selected) {
        if (!tracks.length) return;
        const { playbackMode } = playback.current.getSnapshot().queue ?? await playback.readQueue();
        if (!active || request !== revision) return;
        selected = tracks[playbackMode === 'shuffle' ? Math.floor(Math.random() * tracks.length) : 0];
      }
      if (!selected) return;
      beginPreparingPlayback(selected);
      await playback.play({ track: selected });
      if (!active || request !== revision) return;
      const queue = playback.current.getSnapshot().queue;
      if (!track || !matchesQueueSample(tracks, queue?.tracks)) {
        const playbackMode = (queue ?? await playback.readQueue()).playbackMode;
        if (!active || request !== revision) return;
        await playback.replaceQueue({
          tracks, playbackMode, crossfadePlayback: readSetting('crossfadePlayback'), crossfadeDurationMs: 3000,
        });
      }
    }
    catch (cause) {
      if (!active || request !== revision || isPlaybackRequestReplacedError(cause)) return;
      error.value = normalizePlaybackErrorMessage(cause);
      player.requirePlayback().reportError(error.value);
    } finally {
      if (active && request === revision) clearPreparingPlayback();
    }
  }
  return { play, error };
}
