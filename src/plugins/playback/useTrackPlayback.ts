import { onScopeDispose, ref } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { isPlaybackRequestReplacedError, normalizePlaybackErrorMessage } from './utils/playback';
import { beginPreparingPlayback, clearPreparingPlayback } from './preparing';
import { startTracks } from './startTracks';

function matchesQueueSample(tracks: readonly Track[], queued: readonly Track[] | undefined) {
  const count = tracks.length;
  if (!queued || queued.length !== count) return false;
  const matchesAt = (index: number) =>
    tracks[index].id === queued[index].id
    && (tracks[index].sourceProviderId && tracks[index].sourceId
      ? tracks[index].sourceProviderId === queued[index].sourceProviderId && tracks[index].sourceId === queued[index].sourceId
      : tracks[index].path === queued[index].path);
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

export function useTrackPlayback(getTracks: () => Track[]) {
  const player = usePlayerStore(), error = ref<string | null>(null);
  let active = true, revision = 0;
  onScopeDispose(() => { active = false; revision++; });
  async function play(track: Track | null = null) {
    if (!active) return;
    const request = ++revision;
    error.value = null;
    player.error = null;
    try {
      const tracks = getTracks();
      if (!track) {
        await startTracks(player, tracks, track);
        return;
      }

      const playback = player.requirePlayback();
      beginPreparingPlayback(track);
      await playback.play({ track });
      if (!active || request !== revision) return;
      if (!matchesQueueSample(tracks, playback.current.getSnapshot().queue?.tracks)) {
        const playbackMode = (playback.current.getSnapshot().queue ?? await playback.readQueue()).playbackMode;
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
      if (track && active && request === revision) clearPreparingPlayback();
    }
  }
  return { play, error };
}
