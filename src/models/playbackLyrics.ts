import type { ShallowRef } from 'vue';
import type { Track } from '../types/music';
import { normalizeTrackLyrics } from '../plugins/lyrics-parser/utils/trackLyrics';
import { isSameTrackForMetadata } from '../plugins/track-info/utils/trackRuntimeMetadata';
import { createTrackUpdates } from './trackUpdates';

export interface PlaybackLyricsResult { track: Track; status: 'idle' | 'loading' | 'ready' | 'empty' | 'error'; error: string | null }
export function createPlaybackLyricsResults(result: ShallowRef<PlaybackLyricsResult | null>) {
  const updates = createTrackUpdates();
  let active = true, last: PlaybackLyricsResult | null = null;
  const publish = (value: PlaybackLyricsResult | null) => { if (active) { last = value; result.value = value; } };
  publish(null);
  return {
    subscribeUpdates: updates.subscribe,
    begin(track: Track | null) { publish(track ? { track, status: normalizeTrackLyrics(track) ? 'ready' : 'loading', error: null } : null); },
    write(track: Track, patch: Partial<Track>) {
      if (!active) return;
      if (last && isSameTrackForMetadata(last.track, track)) publish({ ...last, track: { ...last.track, ...patch } });
      updates.publish({ track, patch });
    },
    status(track: Track, status: PlaybackLyricsResult['status'], error: string | null = null) {
      if (last && isSameTrackForMetadata(last.track, track)) publish({ ...last, status, error });
    },
    dispose() { active = false; updates.dispose(); if (result.value === last) result.value = null; },
  };
}
