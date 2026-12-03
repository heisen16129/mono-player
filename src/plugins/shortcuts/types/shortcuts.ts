

export type ShortcutAction =
  | 'togglePlayback'
  | 'nextTrack'
  | 'previousTrack'
  | 'volumeUp'
  | 'volumeDown'
  | 'toggleDesktopLyrics'
  | 'toggleFavorite'
  | 'togglePlaybackMode';

export type ShortcutBindings = Record<ShortcutAction, string>;
