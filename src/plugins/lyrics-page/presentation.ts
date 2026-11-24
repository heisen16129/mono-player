import type { LyricsPresentation, LyricsPresentationSnapshot } from '../../../packages/plugin-contracts/src/lyrics-presentation';

const initial = Object.freeze({ hasOpenedLyrics: false, isLyricsOpen: false, isLyricsTransitioning: false, isLibraryVisible: true, isLyricsDesktopTransparent: false, transitionId: 0 });
export function createLyricsPresentation(): LyricsPresentation & { dispose(): void } {
  let snapshot: LyricsPresentationSnapshot = initial, active = true;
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
    toggle() {
      assertActive(); if (snapshot.isLyricsOpen) { close(); return; }
      publish({ hasOpenedLyrics: true, isLyricsOpen: true, isLyricsTransitioning: true, isLibraryVisible: false, transitionId: snapshot.transitionId + 1 });
    },
    close,
    preload() { assertActive(); publish({ hasOpenedLyrics: true }); },
    // View cleanup may arrive after the provider has already withdrawn.
    setDesktopTransparency(enabled) { if (active) publish({ isLyricsDesktopTransparent: enabled && snapshot.isLyricsOpen }); },
    finishEnter(id) { if (active && snapshot.transitionId === id && snapshot.isLyricsOpen) publish({ isLyricsTransitioning: false }); },
    finishLeave(id) { if (active && snapshot.transitionId === id && !snapshot.isLyricsOpen) publish({ isLyricsTransitioning: false, isLibraryVisible: true }); },
    dispose() { if (!active) return; active = false; listeners.clear(); snapshot = initial; },
  };
}
