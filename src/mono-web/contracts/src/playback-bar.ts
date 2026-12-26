export interface PlaybackBarContext {
  readonly lyricsOpen: boolean;
  readonly displayMode: 'always' | 'hover-tools' | 'hidden';
  readonly rendererOwnsSurface: boolean;
}

export interface PlaybackBarSnapshot {
  readonly manuallyHidden: boolean;
  readonly hidden: boolean;
}

/** Presentation only. Stopping this provider must not stop audio playback. */
export interface PlaybackBarPresentation {
  getSnapshot(): PlaybackBarSnapshot;
  subscribe(listener: () => void): () => void;
  updateContext(context: PlaybackBarContext): void;
}
