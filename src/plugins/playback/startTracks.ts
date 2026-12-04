import { readSetting } from '../../plugin-host/ui/featureSettings';
import { beginPreparingPlayback } from './preparing';
import type { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';

export async function startTracks(player: ReturnType<typeof usePlayerStore>, tracks: Track[], requestedTrack: Track | null = null, startPosition = 0) {
  const playback = player.requirePlayback();
  const playbackMode = await playback.mode.read();
  beginPreparingPlayback(requestedTrack ?? (playbackMode === 'shuffle' ? null : tracks[0] ?? null));
  return await playback.startQueue({
      tracks, requestedSource: requestedTrack?.path ?? null, startPosition,
      playbackMode, seamlessPlayback: readSetting('seamlessPlayback'),
      crossfadePlayback: readSetting('crossfadePlayback'), crossfadeDurationMs: 3000,
  });
}
