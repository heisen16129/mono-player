import type { PlayerSettings } from '../../../types/music';
import type { LyricsBackgroundSettings } from '../types/background';

export const MIN_LYRIC_FONT_SIZE = 14;

export const MAX_LYRIC_FONT_SIZE = 34;

export const DEFAULT_LYRICS_BACKGROUND: LyricsBackgroundSettings = {
  source: 'cover',
  color: '#000000',
  colorMode: 'custom',
  coverColor: '',
  mediaPath: '',
  mediaKind: 'image',
  wallpaperRoot: '',
  wallpaperProjectId: '',
  wallpaperTitle: '',
  wallpaperProjectType: 'unknown',
  wallpaperMediaPath: '',
  wallpaperPreviewPath: '',
  opacity: 0.72,
  blur: 0,
  windowOpacity: 1,
  positionX: 50,
  positionY: 50,
  scale: 1,
};

export const lyricsRenderersDefaults = {
lyricFontSize: 17,
localLyricFormatOrder: ['lrc', 'yrc', 'qrc', 'krc', 'trans', 'txt'],
useThemeLyricColor: true,
lyricFontColor: '#e31a1a',
lyricsBackground: DEFAULT_LYRICS_BACKGROUND
} satisfies Partial<PlayerSettings>;
