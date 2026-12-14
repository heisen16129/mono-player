import type { LyricsBundle, LyricsDocument, LyricsInput } from '../../../packages/plugin-contracts/src/lyrics';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

export interface Clock { position: number; sampledAt: number; playing: boolean; speed: number }
export function positionAt(clock: Clock, now: number, duration: number | null) {
  const elapsed = clock.playing ? Math.max(0, now - clock.sampledAt) * clock.speed / 1000 : 0;
  return Math.max(0, Math.min(duration ?? Infinity, clock.position + elapsed));
}

export interface AdvancedTrack {
  path?: string;
  title?: string;
  artist?: string | string[] | null;
  album?: string | null;
  duration?: number | null;
  associatedLyrics?: LyricsBundle | null;
  lyrics?: LyricsBundle | null;
}
export function rawTrackLyrics(track: AdvancedTrack): LyricsInput | undefined {
  for (const bundle of [track.associatedLyrics, track.lyrics]) {
    const valid = Array.isArray(bundle?.lyrics) ? bundle.lyrics.filter(item =>
      typeof item?.format === 'string' && item.format.trim() && typeof item.content === 'string' && item.content.trim()) : [];
    const picked = valid.find(item => item.format === bundle?.defaultFormat) ?? valid[0];
    if (picked) return { format: picked.format, content: picked.content };
  }
}
export async function readTrackLyrics(
  track: AdvancedTrack,
  lookup: () => Promise<LyricsInput | null>,
  parse: (input: LyricsInput) => Promise<LyricsDocument | null>,
  current: () => boolean,
): Promise<LyricsStyleSnapshot['lines'] | undefined> {
  const input = rawTrackLyrics(track) ?? await lookup();
  if (!current()) return undefined;
  if (!input) return [];
  const document = await parse(input);
  return current() ? document?.lines ?? [] : undefined;
}
export function sameSource(left: string | null | undefined, right: string | null | undefined) {
  if (!left || !right) return false;
  if (left === right) return true;
  const windows = (path: string) => /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\');
  return windows(left) && windows(right) && left.replaceAll('\\', '/').toLowerCase() === right.replaceAll('\\', '/').toLowerCase();
}
