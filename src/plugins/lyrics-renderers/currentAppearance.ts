import { DEFAULT_LYRICS_RENDERER_ID } from './registry';

export const lyricsRendererSelectionNamespace = 'mono.lyrics-renderer';
export const lyricsAppearanceNamespace = 'mono.lyrics-appearance';
export const lyricsFallbackColorNamespace = 'mono.lyrics-page-ui';

export interface LyricsColorSettings {
  useThemeLyricColor?: boolean;
  lyricFontColor?: string;
  lyricHighlightColor?: string;
  lyricGlowColor?: string;
}

interface LyricsAppearanceReader {
  read<T>(payload: { namespace: string }): Promise<T | undefined>;
}

/** Read saved settings without relying on the main window's renderer registry or Vue state. */
export async function readCurrentLyricsAppearance(service: LyricsAppearanceReader, isCurrent = () => true) {
  const [selected, fallback] = await Promise.all([
    service.read<{ rendererId?: unknown }>({ namespace: lyricsRendererSelectionNamespace }),
    service.read<LyricsColorSettings>({ namespace: lyricsFallbackColorNamespace }),
  ]);
  if (!isCurrent()) return;
  const id = selected?.rendererId;
  const rendererId = typeof id === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(id) ? id : DEFAULT_LYRICS_RENDERER_ID;
  const namespace = lyricsAppearanceNamespace + '.' + rendererId;
  const profile = await service.read<Record<string, unknown> & LyricsColorSettings>({ namespace });
  if (!isCurrent()) return;
  const colors: LyricsColorSettings = {
    useThemeLyricColor: profile?.useThemeLyricColor ?? fallback?.useThemeLyricColor,
    lyricFontColor: profile?.lyricFontColor ?? fallback?.lyricFontColor,
    lyricHighlightColor: profile?.lyricHighlightColor ?? fallback?.lyricHighlightColor,
    lyricGlowColor: profile?.lyricGlowColor ?? fallback?.lyricGlowColor,
  };
  return { rendererId, namespace, appearance: profile ?? {}, colors };
}

export function resolveLyricsPalette(settings: LyricsColorSettings, artworkColor: string) {
  const base = settings.useThemeLyricColor ? artworkColor || '#a9b8c8' : settings.lyricFontColor || '#e31a1a';
  const highlight = settings.lyricHighlightColor?.trim() || base;
  const glow = settings.lyricGlowColor?.trim() || highlight;
  return { base, highlight, glow };
}
