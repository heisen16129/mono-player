import type { Track } from '../../../types/music';

export function trackArtworkSource(track: Pick<Track, 'artwork'> | null | undefined) {
  return track?.artwork ?? null;
}
