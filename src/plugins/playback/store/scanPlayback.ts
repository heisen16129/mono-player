import type { PlaybackService } from '../types';
import type { Track } from '../../../types/music';
import { readSetting } from '../../../plugin-host/ui/featureSettings';

export async function initializeScanPlayback(playback: PlaybackService, tracks: Track[]) {
  return playback.restoreQueue({
    tracks,
    currentSource: tracks[0].path,
    currentTime: 0,
    playbackMode: (playback.current.getSnapshot().queue ?? await playback.readQueue()).playbackMode,
    seamlessPlayback: readSetting('seamlessPlayback'),
    crossfadePlayback: readSetting('crossfadePlayback'),
    crossfadeDurationMs: 3000,
    onlyIfEmpty: true,
  });
}
