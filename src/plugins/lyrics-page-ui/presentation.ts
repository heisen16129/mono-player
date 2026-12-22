import type { LyricsHomeTransitions, LyricsPresentation, LyricsPresentationSnapshot } from '../../../packages/plugin-contracts/src/lyrics-presentation';

const initial = Object.freeze({ hasOpenedLyrics: false, isLyricsOpen: false, isLyricsTransitioning: false, isLibraryVisible: true, isLyricsDesktopTransparent: false, transitionId: 0, moveBackground: true });
export function createLyricsPresentation(): LyricsPresentation & { dispose(): void } {
  let snapshot: LyricsPresentationSnapshot = initial, active = true;
  let homeTransitions: LyricsHomeTransitions | undefined;
  const listeners = new Set<() => void>();
  function assertActive() { if (!active) throw new Error('Lyrics presentation has stopped'); }
  function publish(patch: Partial<LyricsPresentationSnapshot>) {
    if (Object.entries(patch).every(([key, value]) => snapshot[key as keyof LyricsPresentationSnapshot] === value)) return;
    snapshot = Object.freeze({ ...snapshot, ...patch });
    for (const listener of [...listeners]) listener();
  }
  function close() {
    assertActive(); if (!snapshot.isLyricsOpen) return;
    publish({ isLyricsOpen: false, isLyricsTransitioning: true, isLibraryVisible: true, isLyricsDesktopTransparent: false, transitionId: snapshot.transitionId + 1 });
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { assertActive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    toggle({ moveBackground = true } = {}) {
      assertActive(); if (snapshot.isLyricsOpen) { close(); return; }
      publish({ hasOpenedLyrics: true, moveBackground: homeTransitions?.open ? false : moveBackground, homeTransitions, isLyricsOpen: true, isLyricsTransitioning: true, isLibraryVisible: true, transitionId: snapshot.transitionId + 1 });
    },
    useHomeTransitions(transitions) {
      assertActive();
      const registration = Object.freeze({
        open: transitions.open && Object.freeze({ ...transitions.open }),
        close: transitions.close && Object.freeze({ ...transitions.close }),
      });
      homeTransitions = registration;
      return () => { if (homeTransitions === registration) homeTransitions = undefined; };
    },
    close,
    preload() { assertActive(); publish({ hasOpenedLyrics: true }); },
    // View cleanup may arrive after the provider has already withdrawn.
    setDesktopTransparency(enabled) { if (active) publish({ isLyricsDesktopTransparent: enabled && snapshot.isLyricsOpen }); },
    finishEnter(id) { if (active && snapshot.transitionId === id && snapshot.isLyricsOpen) publish({ isLyricsTransitioning: false, isLibraryVisible: snapshot.moveBackground !== false }); },
    finishLeave(id) { if (active && snapshot.transitionId === id && !snapshot.isLyricsOpen) publish({ isLyricsTransitioning: false, isLibraryVisible: true }); },
    dispose() { if (!active) return; active = false; homeTransitions = undefined; listeners.clear(); snapshot = initial; },
  };
}
