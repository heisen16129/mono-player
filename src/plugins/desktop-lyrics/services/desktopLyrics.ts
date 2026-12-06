import type { CorePlayback } from '../../../../packages/plugin-contracts/src/playback';

export type DesktopLyricsAction = 'previous' | 'toggle-play' | 'next' | 'close' | { type: 'seek'; time: number };


export async function openDesktopLyricsWindow(playback: CorePlayback) {
  await playback.openDesktopWindow();
}

export async function toggleDesktopLyricsWindow(playback: CorePlayback) {
  const { closeDesktopLyrics, openSelectedDesktopLyrics, isDesktopLyricsVisible } = await import('./desktopLyricsOptions');
  if (await isDesktopLyricsVisible(playback)) { await closeDesktopLyrics(playback); return null; }
  await openSelectedDesktopLyrics(playback);
  return null;
}
