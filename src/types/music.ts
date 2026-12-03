import type { Locale } from '../plugins/ui-language/types/locale';
import type { ShortcutBindings } from '../plugins/shortcuts/types/shortcuts';
import type { LyricsBackgroundSettings } from '../plugins/lyrics-renderers/types/background';
import type { PlaybackQualityFallback } from '../plugins/playback/types/settings';
import type { OnlinePlaybackFailureAction } from '../plugins/playback/types/settings';

export type { LyricsBundle as TrackLyrics, LyricsVariant as TrackLyricVariant } from '../../packages/plugin-contracts/src/lyrics';

export type { LibraryTrack as Track } from '../../packages/plugin-contracts/src/library';

export type {DownloadItem} from '../../packages/plugin-contracts/src/downloads';

export type { LyricsLine as LyricLine, LyricsWord as LyricWord } from '../../packages/plugin-contracts/src/lyrics';

export type { BuiltInTheme, CustomThemeId, AppTheme, CustomTheme } from '../../packages/plugin-contracts/src/ui-theme';

export interface PlayerSettings {
  musicDir: string;
  musicDirs: string[];
  closeAction: 'exit' | 'tray';
  locale: Locale;
  sleepTimerAction: 'stop' | 'exit' | 'finishTrack';
  sleepTimerMinutes: number;
  lyricsDockMode: 'always' | 'hover-tools' | 'hidden';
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

export type {PlaybackSession} from '../../packages/plugin-contracts/src/playback';

export type {LibraryPlaylist as UserPlaylist} from '../../packages/plugin-contracts/src/library';
