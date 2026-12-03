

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
