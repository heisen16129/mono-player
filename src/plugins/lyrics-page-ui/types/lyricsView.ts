import type { Track, TrackLyrics } from '../../../types/music';

export type LyricsViewStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface LyricsViewProps {
  activeTrack: Track | null;
  currentTime: number;
  isPlaying: boolean;
  isFavorite: boolean;
  isOpen: boolean;
  isPlayerDockHidden: boolean;
  lyricFormat?: string | null;
  lyricsMetadata?: TrackLyrics | null;
  lyricsStatus?: LyricsViewStatus;
  lyricsError?: string | null;
}

export interface LyricsViewEmits {
  close: [];
}

