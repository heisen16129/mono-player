import type { PlaybackService } from '../types';
import type { PlayerSettings, Track } from '../../../types/music';

export async function initializeScanPlayback(playback: PlaybackService, tracks: Track[], settings: PlayerSettings) {
  return playback.restoreQueue({
    tracks,
    currentSource: tracks[0].path,
    currentTime: 0,
    playbackMode: await playback.mode.read(),
    seamlessPlayback: settings.seamlessPlayback,
    crossfadePlayback: settings.crossfadePlayback,
    crossfadeDurationMs: 3000,
    onlyIfEmpty: true,
  });
}
