export interface LyricsPresentationSnapshot {
  readonly hasOpenedLyrics: boolean;
  readonly isLyricsOpen: boolean;
  readonly isLyricsTransitioning: boolean;
  readonly isLibraryVisible: boolean;
  readonly isLyricsDesktopTransparent: boolean;
  readonly transitionId: number;
}
export interface LyricsPresentation {
  getSnapshot(): LyricsPresentationSnapshot;
  subscribe(listener: () => void): () => void;
  toggle(): void;
  close(): void;
  preload(): void;
  setDesktopTransparency(enabled: boolean): void;
  finishEnter(transitionId: number): void;
  finishLeave(transitionId: number): void;
}
