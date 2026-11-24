import type { SubtitleTracks } from './appearance';

export function matchSubtitleTracks(time: number | null, tracks?: SubtitleTracks) {
  if (time === null || !tracks) return {};
  return {
    translation: tracks.translation?.find(line => line.time !== null && Math.abs(line.time - time) < .25)?.text,
    romanization: tracks.romanization?.find(line => line.time !== null && Math.abs(line.time - time) < .25)?.text,
  };
}
