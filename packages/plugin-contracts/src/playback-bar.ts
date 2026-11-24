export interface PlaybackBarContext {
  readonly trackId: number | null;
  readonly playing: boolean;
  readonly lyricsOpen: boolean;
  readonly autoHideEnabled: boolean;
  readonly rendererOwnsSurface: boolean;
}

export interface PlaybackBarSnapshot {
  readonly manuallyHidden: boolean;
  readonly hidden: boolean;
  readonly showHotZone: boolean;
}

/** Presentation only. Stopping this provider must not stop audio playback. */
export interface PlaybackBarPresentation {
  getSnapshot(): PlaybackBarSnapshot;
  subscribe(listener: () => void): () => void;
  updateContext(context: PlaybackBarContext): void;
  hide(): void;
  show(): void;
  hover(): void;
  leave(): void;
}
