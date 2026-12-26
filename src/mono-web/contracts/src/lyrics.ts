/** Private host-selected local reference; never accepted from an external source. */
export interface LocalLyricsTrack {
  path: string;
  title: string;
  artist: string[] | null;
}

export interface LyricsVariant {
  format: string;
  content: string;
  sourceUrl?: string | null;
  quality?: string | null;
}

export interface LyricsBundle {
  providerId?: string | null;
  providerName?: string | null;
  trackId?: string | null;
  defaultFormat?: string | null;
  lyrics: LyricsVariant[];
  trackRaw?: unknown;
}

export interface LocalLyricsSource {
  resolve(track: LocalLyricsTrack): Promise<LyricsBundle | null>;
}

export interface LyricsWord {
  time: MediaSeconds;
  duration?: MediaSeconds | null;
  text: string;
}
export interface LyricsLine {
  time: MediaSeconds | null;
  text: string;
  words?: LyricsWord[];
}
export interface LyricsDocument { timeUnit: 'seconds'; lines: LyricsLine[] }
export interface LyricsInput { content: string | null; format: string | null }
export interface LyricsParser { parse(input: LyricsInput): Promise<LyricsDocument> }
import { mediaSeconds, type MediaSeconds } from './index';


export function lyricsDocument(lines: LyricsLine[]): LyricsDocument {
  for (const line of lines) {
    if (line.time !== null) mediaSeconds(line.time);
    for (const word of line.words ?? []) {
      mediaSeconds(word.time);
      if (word.duration != null) mediaSeconds(word.duration);
    }
  }
  return { timeUnit: 'seconds', lines };
}
