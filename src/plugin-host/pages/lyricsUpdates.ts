import { watch } from 'vue';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

/** Wake the authorized content feed only when content/settings change, never on clock ticks. */
export function watchLyricsUpdates(read: (canReadCover: boolean) => LyricsStyleSnapshot, changed: () => void) {
  return watch(() => {
    const value = read(true);
    return [
      value.preview, value.source, value.title, value.artist, value.album,
      value.cover, value.associatedArtwork, value.variant, value.duration, value.isPlaying,
      value.lyricTimeOffset, value.playbackSpeed, value.lyricsPending, JSON.stringify(value.typography),
      JSON.stringify(value.background),
      // Live host lines are already memoized. Editor sample lines may be recreated each read.
      value.preview ? JSON.stringify(value.lines) : value.lines,
      value.preview ? value.activeLyricIndex : undefined,
    ] as const;
  }, (next, previous) => {
    if (next.some((value, index) => value !== previous[index])) changed();
  }, { flush: 'post' });
}
