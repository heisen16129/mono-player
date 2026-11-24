import type { VisualizerBackgroundConfig } from '@folia/components/visualizer/backgrounds/definition';
import type { LyricsBackgroundState } from '../../packages/plugin-contracts/src/lyrics-style';

export function backgroundConfig(state?: LyricsBackgroundState): VisualizerBackgroundConfig {
  if (!state || state.renderedByHost) return { transparent: true };
  const { mode, source, tuning } = state;
  if (mode === 'common') return { mode, common: {
    useCoverColorBg: state.coverColors, opacity: state.coverOpacity,
    disableGeometricBackground: !state.geometric, disableVignette: !state.vignette,
  } };
  if (mode === 'latent' || mode === 'monet' || mode === 'nomand' || (mode === 'sora' && source === 'cover-derived')) {
    return { mode, [mode]: { tuning } } as VisualizerBackgroundConfig;
  }
  return { transparent: true };
}
