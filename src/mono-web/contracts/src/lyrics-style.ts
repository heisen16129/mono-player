export interface LyricsBackgroundState {
  mode: string;
  source?: string;
  tuning?: Record<string, unknown>;
  renderedByHost: boolean;
  coverColors: boolean;
  coverOpacity: number;
  geometric: boolean;
  vignette: boolean;
}

/** Current lyrics stage, exposed to authorized isolated lyrics renderer pages. Times are in seconds. */
export interface LyricsStyleSnapshot {
  /** The renderer is displayed in the style editor. */
  preview?: boolean;
  /** The realtime preview is following actively playing audio. */
  liveAudio?: boolean;
  source?: string;
  variant?: number;
  background?: LyricsBackgroundState;
  title: string;
  artist: string;
  album: string;
  cover: string | null;
  associatedArtwork?: string | null;
  currentTime: number;
  playbackSpeed?: number;
  lyricsPending?: boolean;
  duration: number | null;
  isPlaying: boolean;
  activeLyricIndex: number;
  lyricTimeOffset: number;
  typography?: {
    fontFamily: string;
    fontSize?: number;
    fontScale: number;
    fontWeight: number | null;
    opacity: number;
    color: string;
    highlight: string;
    glow: string;
  };
  lines: Array<{ text: string; time: number | null; translation?: string; romanization?: string; words?: Array<{ text: string; time: number; duration?: number | null }> }>;
}

export interface LyricsImageControl {
  storageKey: string;
  group: string;
  label: string;
  kind?: string;
  single?: boolean;
  previewSlots?: number;
  round?: boolean;
  source?: { key: string; custom: string; fallback: string };
  enabledBy?: string;
}

/** A variant backed by a JSON field in the package configuration. */
export interface PackageLyricsStyle {
  id: string;
  name: string;
  variant: number;
  storageKey: string;
  edgeToEdge?: boolean;
  fillPreview?: boolean;
  expandedSettings?: boolean;
  subtitleTracks?: boolean;
  thumbnailWebp?: string;
  fields: Array<{
    key: string; label: string; type: 'switch' | 'number' | 'select' | 'text' | 'radio' | 'range' | 'color';
    defaultValue: boolean | number | string;
    placement?: 'background';
    visibleWhen?: { key: string; equals: boolean | string };
    group?: string; min?: number; max?: number; step?: number;
    options?: Array<{ value: string; label: string }>;
  }>;
  imageControls?: LyricsImageControl[];
  deferredFields?: string[];
  privateFields?: string[];
}
