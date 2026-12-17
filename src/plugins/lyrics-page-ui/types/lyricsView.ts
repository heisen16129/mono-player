import type { LyricsBackgroundOptions } from '../backgroundOnly';
import type { Track, TrackLyrics } from '../../../types/music';
import type { LyricsPalette } from '../../lyrics-renderers/currentAppearance';

export type LyricsViewStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface LyricsViewProps {
  moveBackground?:boolean;
  backgroundOnly?:boolean;
  backdrop?:LyricsBackgroundOptions;
  palette: LyricsPalette;
  activeTrack: Track | null;
  currentTime: number;
  playbackSpeed: number;
  isPlaying: boolean;
  isFavorite: boolean;
  isOpen: boolean;
  isClosing: boolean;
  isPlayerDockHidden: boolean;
  lyricFormat?: string | null;
  lyricsMetadata?: TrackLyrics | null;
  lyricsStatus?: LyricsViewStatus;
  lyricsError?: string | null;
}

export interface LyricsViewEmits {
  close: [];
}

