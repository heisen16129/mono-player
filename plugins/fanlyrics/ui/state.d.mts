import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

export interface FanState {
  trackKey: string;
  lines: LyricsStyleSnapshot['lines'];
  config: Record<string, string | number | boolean>;
  playback: { isPlaying: boolean };
  ui: Record<string, string | number | boolean | undefined>;
}
export function createState(): FanState;
export function lyricTime(state: FanState, now: number): number;
export function applyMessage(state: FanState, message: object, now: number): string | false;
