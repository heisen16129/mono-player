export type LyricsBackgroundKind = 'plugin' | 'loading' | 'styled' | 'media' | 'web-live' | 'web-poster';

export function selectLyricsBackground(options: {
  plugin: boolean;
  loading?: boolean;
  useStyledBackground: boolean;
  liveWeb?: boolean;
  webPoster?: boolean;
}): LyricsBackgroundKind {
  if (options.plugin) return 'plugin';
  // Mount the live page while loading so it can signal readiness.
  if (options.liveWeb) return 'web-live';
  if (options.loading) return 'loading';
  if (options.useStyledBackground) return 'styled';
  return options.webPoster ? 'web-poster' : 'media';
}
