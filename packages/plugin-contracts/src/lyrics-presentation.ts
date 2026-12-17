export interface LyricsHomeTransition {
  readonly kind: 'home-fade';
  readonly durationMs: number;
}
export interface LyricsHomeTransitions {
  readonly open?: LyricsHomeTransition;
  readonly close?: LyricsHomeTransition;
}
export interface LyricsPresentationSnapshot {
  readonly hasOpenedLyrics: boolean;
  readonly isLyricsOpen: boolean;
  readonly isLyricsTransitioning: boolean;
  readonly isLibraryVisible: boolean;
  readonly isLyricsDesktopTransparent: boolean;
  readonly transitionId: number;
  readonly moveBackground?: boolean;
  readonly homeTransitions?: LyricsHomeTransitions;
}
export interface LyricsPresentation {
  getSnapshot(): LyricsPresentationSnapshot;
  subscribe(listener: () => void): () => void;
  toggle(options?: { moveBackground?: boolean }): void;
  useHomeTransitions(transitions: LyricsHomeTransitions): () => void;
  close(): void;
  preload(): void;
  setDesktopTransparency(enabled: boolean): void;
  finishEnter(transitionId: number): void;
  finishLeave(transitionId: number): void;
}
