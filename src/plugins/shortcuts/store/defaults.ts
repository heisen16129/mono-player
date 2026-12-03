import type { PlayerSettings } from '../../../types/music';
import type { ShortcutBindings } from '../types/shortcuts';

export const DEFAULT_SHORTCUT_BINDINGS: ShortcutBindings = {
  togglePlayback: 'Space',
  nextTrack: 'Ctrl+Right',
  previousTrack: 'Ctrl+Left',
  volumeUp: 'Ctrl+Up',
  volumeDown: 'Ctrl+Down',
  toggleDesktopLyrics: 'Ctrl+L',
  toggleFavorite: 'Ctrl+F',
  togglePlaybackMode: 'Ctrl+M',
};

export const shortcutsDefaults = {
enableAppShortcuts: true,
appShortcuts: DEFAULT_SHORTCUT_BINDINGS
} satisfies Partial<PlayerSettings>;
