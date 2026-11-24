export type { LyricsBundle as TrackLyrics, LyricsVariant as TrackLyricVariant } from '../../packages/plugin-contracts/src/lyrics';

export type { LibraryTrack as Track } from '../../packages/plugin-contracts/src/library';

export type {DownloadItem} from '../../packages/plugin-contracts/src/downloads';

export type { LyricsLine as LyricLine, LyricsWord as LyricWord } from '../../packages/plugin-contracts/src/lyrics';

export type AppLocale = 'zh-CN' | 'en-US' | (string & {});
export type Locale = 'system' | AppLocale;
export type { BuiltInTheme, CustomThemeId, AppTheme, CustomTheme } from '../../packages/plugin-contracts/src/ui-theme';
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

export type LyricsBackgroundSource = 'cover' | 'color' | 'media' | 'wallpaper';
export type LyricsBackgroundMediaKind = 'image' | 'video';
export type LyricsWallpaperProjectType = 'image' | 'video' | 'scene' | 'web' | 'application' | 'unknown';

export interface LyricsBackgroundSettings {
  source: LyricsBackgroundSource;
  color: string;
  colorMode: 'custom' | 'cover';
  coverColor: string;
  mediaPath: string;
  mediaKind: LyricsBackgroundMediaKind;
  wallpaperRoot: string;
  wallpaperProjectId: string;
  wallpaperTitle: string;
  wallpaperProjectType: LyricsWallpaperProjectType;
  wallpaperMediaPath: string;
  wallpaperPreviewPath: string;
  opacity: number;
  blur: number;
  windowOpacity: number;
  positionX: number;
  positionY: number;
  scale: number;
}

export interface PlayerSettings {
  musicDir: string;
  musicDirs: string[];
  closeAction: 'exit' | 'tray';
  locale: Locale;
  sleepTimerAction: 'stop' | 'exit' | 'finishTrack';
  sleepTimerMinutes: number;
  autoHideLyricsDock: boolean;
  lyricFontSize: number;
  localLyricFormatOrder: string[];
  useThemeLyricColor: boolean;
  lyricFontColor: string;
  lyricHighlightColor?: string;
  lyricGlowColor?: string;
  lyricsBackground: LyricsBackgroundSettings;
  downloadDir: string;
  audioCacheDir: string;
  audioCacheMaxMb: number;
  searchHistoryLimit: number;
  showTrackNumbers: boolean;
  showTrackCovers: boolean;
  enableLocalMetadataEditing: boolean;
  enableTrackMetadataEdit: boolean;
  enableTrackCoverEdit: boolean;
  enableTrackDurationRefresh: boolean;
  qualityFallback: PlaybackQualityFallback;
  onlinePlaybackFailureAction: OnlinePlaybackFailureAction;
  seamlessPlayback: boolean;
  fadePlayback: boolean;
  crossfadePlayback: boolean;
  enableAppShortcuts: boolean;
  appShortcuts: ShortcutBindings;
}

export type PlaybackQualityFallback = 'lower' | 'higher' | 'none';
export type OnlinePlaybackFailureAction = 'pause' | 'next';

export type {PlaybackSession} from '../../packages/plugin-contracts/src/playback';

export type {LibraryPlaylist as UserPlaylist} from '../../packages/plugin-contracts/src/library';

export type PlaybackMode = 'shuffle' | 'repeat' | 'fixed' | 'order' | 'once';

