export const lyricsCoverColor = 'cover';

export interface LyricsColorSettings {
  useThemeLyricColor?: boolean;
  lyricFontColor?: string;
  lyricHighlightColor?: string;
  lyricGlowColor?: string;
}

export function lyricsPaletteUsesCover(settings: LyricsColorSettings) {
  return settings.useThemeLyricColor === true
    || settings.lyricHighlightColor === lyricsCoverColor
    || settings.lyricGlowColor === lyricsCoverColor;
}

export type LyricsPalette = { base: string; highlight: string; glow: string };

export function resolveLyricsPalette(settings: LyricsColorSettings, artworkColor: string): LyricsPalette {
  const fromCover = artworkColor || '#a9b8c8';
  const base = settings.useThemeLyricColor ? fromCover : settings.lyricFontColor || '#e31a1a';
  const highlight = settings.lyricHighlightColor === lyricsCoverColor ? fromCover : settings.lyricHighlightColor?.trim() || base;
  const glow = settings.lyricGlowColor === lyricsCoverColor ? fromCover : settings.lyricGlowColor?.trim() || highlight;
  return { base, highlight, glow };
}

export const defaultPlaybackLyricsPalette = resolveLyricsPalette({ useThemeLyricColor: true }, '');
