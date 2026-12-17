import type { Component } from 'vue';
import type { MonetBackgroundTuning, NomandBackgroundTuning } from '../backgrounds/folia/types';
import type {
  PluginConfig,
  PluginConfigSchema,
} from '../../../types/plugin';
import type { LyricLine } from '../../../types/music';
import type { LyricsBackgroundMediaKind, LyricsBackgroundSource } from './background';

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

export interface LyricsRendererContext {
  palette: import('../currentAppearance').LyricsPalette;
  appearance?: import('../appearance').LyricsAppearance;
  subtitleTracks?: import('../appearance').SubtitleTracks;
  isOpen:boolean;
  backgroundOnly?:boolean;
  lines: LyricLine[];
  currentTime: number;
  playbackSpeed: number;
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
  label: string;
  title: string;
  artist: string;
  album: string;
  duration: number | null;
  config: PluginConfig;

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
  imageSettings?: { packageId: string; styleKey: string; controls: import('../../../../packages/plugin-contracts/src/lyrics-style').LyricsImageControl[] };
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
