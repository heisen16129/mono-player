import type { PlaybackBarContext, PlaybackBarPresentation, PlaybackBarSnapshot } from '../../../packages/plugin-contracts/src/playback-bar';

export interface PlaybackBarClock { schedule(callback: () => void, delay: number): () => void }

export function createPlaybackBarPresentation(clock: PlaybackBarClock): PlaybackBarPresentation & { dispose(): void } {
  let context: PlaybackBarContext = { trackId: null, playing: false, lyricsOpen: false, autoHideEnabled: false, rendererOwnsSurface: false };
  let snapshot: PlaybackBarSnapshot = Object.freeze({ manuallyHidden: false, hidden: false, showHotZone: false });
  let active = true, hovered = false, manuallyHidden = false, readyToHide = false, revision = 0;
  let cancel: (() => void) | undefined;
  const listeners = new Set<() => void>();
  function assertActive() { if (!active) throw new Error('Playback bar presentation has stopped'); }
  function publish() {
    const autoHide = context.autoHideEnabled && context.lyricsOpen && context.playing && readyToHide;
    const hidden = context.lyricsOpen && (context.rendererOwnsSurface || manuallyHidden || (autoHide && !hovered));
    const showHotZone = autoHide && !context.rendererOwnsSurface;
    if (snapshot.manuallyHidden === manuallyHidden && snapshot.hidden === hidden && snapshot.showHotZone === showHotZone) return;
    snapshot = Object.freeze({ manuallyHidden, hidden, showHotZone });
    for (const listener of [...listeners]) listener();
  }
  function clearTimer() { revision++; cancel?.(); cancel = undefined; }
  function schedule() {
    clearTimer(); readyToHide = false;
    if (!context.autoHideEnabled || !context.lyricsOpen || !context.playing) return;
    const generation = revision;
    cancel = clock.schedule(() => {
      if (!active || revision !== generation) return;
      cancel = undefined; readyToHide = true; publish();
    }, 10000);
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { assertActive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    updateContext(next) {
      assertActive();
      const reschedule = context.trackId !== next.trackId || context.playing !== next.playing
        || context.lyricsOpen !== next.lyricsOpen || context.autoHideEnabled !== next.autoHideEnabled;
      if (context.trackId !== next.trackId || !next.lyricsOpen) manuallyHidden = false;
      context = { ...next };
      if (reschedule) { hovered = false; schedule(); }
      publish();
    },
    hide() { assertActive(); if (!context.lyricsOpen) return; manuallyHidden = true; hovered = false; publish(); },
    show() { assertActive(); manuallyHidden = false; hovered = false; schedule(); publish(); },
    hover() { assertActive(); hovered = true; publish(); },
    leave() { assertActive(); hovered = false; publish(); },
    dispose() { if (!active) return; active = false; clearTimer(); listeners.clear(); },
  };
}
