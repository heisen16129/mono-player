import type { CorePlayback } from '../../../../contracts/src/playback';
import { openDesktopLyricsWindow } from './desktopLyrics';

export const closeDesktopLyrics = (playback: CorePlayback) => playback.closeDesktopWindow();
export const isDesktopLyricsVisible = (playback: CorePlayback) => playback.isDesktopWindowVisible();
export async function openSelectedDesktopLyrics(playback: CorePlayback) {
  await openDesktopLyricsWindow(playback);
}
