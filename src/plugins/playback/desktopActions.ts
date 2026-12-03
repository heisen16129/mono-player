import { shallowRef } from 'vue';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import { listenDesktopActions } from './desktopActionQueue';
import { normalizePlaybackErrorMessage } from './utils/playback';

export const desktopLyricsReadyRevision = shallowRef(0);
export function listenForDesktopPlayback(service: CorePlayback, current: () => boolean, report: (message: string) => void) {
  return listenDesktopActions(service, current, async (action, playback, allowed) => {
    if (!allowed()) return;
    try {
      if (typeof action === 'object') await playback.seek(action.time);
      else if (action === 'toggle-play') {
        const playing = await playback.isPlaying();
        if (!allowed()) return;
        if (playing) await playback.pause(true); else await playback.resume();
      } else await playback[action === 'next' ? 'next' : 'previous']();
    } catch (error) { if (allowed()) report(normalizePlaybackErrorMessage(error, '桌面播放操作失败')); }
  }, () => { desktopLyricsReadyRevision.value++; });
}
