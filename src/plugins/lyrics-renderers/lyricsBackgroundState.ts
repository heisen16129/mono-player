import type { LyricsBackgroundState } from '../../../packages/plugin-contracts/src/lyrics-style';
import { foliaMediaSource } from './backgrounds/settings';
import type { LyricsAppearance } from './appearance';

export function lyricsBackgroundState(settings: LyricsAppearance, wallpaperProjectId: string): LyricsBackgroundState {
  const { backgroundMode: mode, backgrounds, coverColors, coverOpacity, geometric, vignette } = settings;
  const source = mode === 'monet' ? backgrounds.monet.backgroundSource
    : mode === 'nomand' ? backgrounds.nomand.imageSource
      : mode === 'sora' ? backgrounds.sora.backgroundSource : undefined;
  const tuning = mode === 'monet' || mode === 'nomand' || mode === 'latent' || mode === 'sora'
    ? { ...backgrounds[mode as "monet" | "nomand" | "latent" | "sora"] } : undefined;
  return { mode, source, tuning, coverColors, coverOpacity, geometric, vignette,
    renderedByHost: mode === 'home' || mode === 'url' || source === 'color' || foliaMediaSource(mode, backgrounds, wallpaperProjectId) === 'wallpaper' || source === 'uploaded-global' };
}
