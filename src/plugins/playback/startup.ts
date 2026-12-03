import type { PlaybackService } from './types';
import type { Track, PlayerSettings } from '../../types/music';
import { isSameQueueSource, queueSourceKey } from './utils/queueSource';

export function createPlaybackStartup(service: () => PlaybackService, queueRevision: () => number,
  libraryTracks: () => Track[], settings: () => Pick<PlayerSettings, 'seamlessPlayback' | 'crossfadePlayback'>) {
  let active = true, pending: Promise<void> | undefined;
  function initialize() {
    if (!active) return Promise.reject(new Error('Playback startup has stopped'));
    if (pending) return pending;
    const playback = service(), revision = queueRevision();
    const current = () => active && queueRevision() === revision && !playback.clock.getSnapshot().isPlaying;
    pending = (async () => {
      const state = await playback.readState();
      if (!current() || state.currentPath || state.isPlaying) return;
      const saved = await playback.readSession();
      if (!current()) return;
      const existing = playback.current.getSnapshot();
      const track = existing.track ?? saved?.currentTrack ?? libraryTracks()[0];
      if (!track) return;
      let tracks = existing.track ? existing.queue?.tracks ?? [] : saved?.currentTrack ? saved.queueTracks : libraryTracks();
      if (!tracks.some(item => isSameQueueSource(item, track))) tracks = [...tracks, track];
      const currentTime = saved?.currentTrack && isSameQueueSource(saved.currentTrack, track) ? saved.currentTime : 0;
      const playbackMode = await playback.mode.read();
      if (!current()) return;
      const preferences = settings();
      try {
        await playback.restoreQueue({ tracks, currentSource: queueSourceKey(track), currentTime, playbackMode,
          onlyIfEmpty: !existing.track, seamlessPlayback: preferences.seamlessPlayback,
          crossfadePlayback: preferences.crossfadePlayback, crossfadeDurationMs: 3000 });
      } catch (error) { if (current()) throw error; }
    })().catch(error => { pending = undefined; if (active) throw error; });
    return pending;
  }
  return { initialize, dispose() { active = false; } };
}
