import type { Component } from 'vue';
import type { MonetBackgroundTuning, NomandBackgroundTuning } from '../plugins/lyrics-renderers/backgrounds/folia/types';
import type {
  PluginConfig,
  PluginConfigSchema,
  PluginSearchProvider,
  PluginSearchTrack,
} from './plugin';
import type {
  LyricLine,
  LyricsBackgroundMediaKind,
  LyricsBackgroundSource,
} from './music';

export interface LyricsRendererBackgroundContext {
  source: LyricsBackgroundSource;
  color: string;
  mediaUrl: string | null;
  mediaKind: LyricsBackgroundMediaKind;
  wallpaperProjectType: string;
  wallpaperFrameUrl?: string;
  opacity: number;
  blur: number;
  monetTuning?: MonetBackgroundTuning;
  nomandTuning?: NomandBackgroundTuning;
  windowOpacity: number;
  positionX: number;
  positionY: number;
  scale: number;
}

export interface LyricsRendererActionMenuContext {
  downloadableLyricFormats: string[];
  fontSize: number;
  hasAssociatedLyrics: boolean;
  hasDownloadableCover: boolean;
  hasLinkedLyrics: boolean;
  isFullscreen: boolean;
  isLyricSyncOpen: boolean;
  isOpen: boolean;
  isPlayerDockHidden: boolean;
  left: number;
  linkedLyricsLabel: string;
  top: number;
  close: () => void;
  clearAssociatedLyrics: () => void;
  closeLyricSync: () => void;
  decreaseFontSize: () => void;
  downloadCover: () => void;
  downloadLyrics: (format: string) => void;
  increaseFontSize: () => void;
  openLyricSearch: () => void;
  openLyricSync: () => void;
  openSettings: () => void;
  toggleFullscreen: () => void;
  togglePlayerDock: () => void;
}

export interface LyricsRendererSearchDialogContext {
  isLoadingMore: boolean;
  isOpen: boolean;
  isSearching: boolean;
  providerId: string | null;
  providers: PluginSearchProvider[];
  query: string;
  resolvingTrackKey: string | null;
  results: PluginSearchTrack[];
  status: string;
  tabItems: Array<{ disabled?: boolean; id: string | null; label: string }>;
  apply: (track: PluginSearchTrack) => void;
  close: () => void;
  scroll: (event: Event) => void;
  search: () => void;
  selectProvider: (id: string | null) => void;
  trackKey: (track: PluginSearchTrack) => string;
  updateQuery: (value: string) => void;
}

export interface LyricsRendererContext {
  appearance?: import('../plugins/lyrics-renderers/appearance').LyricsAppearance;
  subtitleTracks?: import('../plugins/lyrics-renderers/appearance').SubtitleTracks;
  actionMenu: LyricsRendererActionMenuContext;
  searchDialog: LyricsRendererSearchDialogContext;
  lines: LyricLine[];
  currentTime: number;
  isPlaying: boolean;
  isFavorite: boolean;
  activeLyricIndex: number;
  lyricTimeOffset: number;
  fontSize: number;
  lyricColor: string | null;
  useThemeLyricColor: boolean;
  lyricHighlightColor?: string;
  lyricGlowColor?: string;
  coverUrl: string | null;
  background: LyricsRendererBackgroundContext;
  isLoading: boolean;
  emptyMessage: string;
  loadingText: string;
  isPlayerDockHidden: boolean;
  isLyricSyncOpen: boolean;
  isScrolling: boolean;
  scrollThumbTop: number;
  label: string;
  title: string;
  artist: string;
  album: string;
  duration: number | null;
  volume: number;
  config: PluginConfig;
  lyricWordProgress: (line: LyricLine, lineIndex: number, wordIndex: number) => string;
  seek: (line: LyricLine) => void;
  beginBrowse: () => void;
  coverError: () => void;
  hideScrollbar: () => void;
  openSearch: () => void;
  restoreRealtime: () => void;
  setLyricsPanelRef: (instance: unknown) => void;
  syncScroll: () => void;
  handleWheel: () => void;
  shiftTiming: (deltaSeconds: number) => void;
  close: () => void;
  togglePlayback: () => void;
  playNext: () => void;
  playPrevious: () => void;
  toggleFavorite: () => void;
  seekToTime: (time: number) => void;
  setVolume: (value: number) => void;
  updateConfig: (config: PluginConfig) => void;
  openActionMenu: (event: MouseEvent) => void;
}

export interface LyricsRendererPlugin {
  id: string;
  name: string;
  nameEn?: string;
  description: string;
  component: Component;
  ownsSurface?: boolean;
  defaultBackgroundConfigKey?: string;
  expandedSettings?: boolean;
  coverThumbnail?: boolean;
  thumbnailAccent?: string;
  animationFields?: readonly string[];
  imageSettings?: { packageId: string; styleKey: string; controls: import('../../packages/plugin-contracts/src/lyrics-style').LyricsImageControl[] };
  configSchema?: PluginConfigSchema | null;
  defaultConfig?: PluginConfig;
  previewComponent?: Component;
  animationSettingsComponent?: Component;
  thumbnailUrl?: string;
  packageConfig?: {
    read: () => Promise<PluginConfig>;
    write: (config: PluginConfig) => Promise<PluginConfig>;
  };
}
