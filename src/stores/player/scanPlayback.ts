import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { PlaybackMode, PlayerSettings, Track } from '../../types/music';

export function initializeScanPlayback(playback: CorePlayback, tracks: Track[], mode: PlaybackMode, settings: PlayerSettings) {
  return playback.restoreQueue({
    tracks,
    currentSource: tracks[0].path,
    currentTime: 0,
    playbackMode: mode,
    seamlessPlayback: settings.seamlessPlayback,
    crossfadePlayback: settings.crossfadePlayback,
    crossfadeDurationMs: 3000,
    onlyIfEmpty: true,
  });
}
