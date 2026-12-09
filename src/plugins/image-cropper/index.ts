import { withBaseDialog } from '../base-dialog/vue';
import type { Context } from '@deepseek-ai/cordis';
import { withArtwork } from '../../composables/useArtworkResource';
import CoverCropDialog from './components/CoverCropDialog.vue';
export const name = 'mono.image-crop.dialog';
export const inject = ['mono.base.dialog', 'mono.remote-client'];
export function apply(ctx: Context) {
  ctx.provide(name, { component: withArtwork(withBaseDialog(CoverCropDialog, ctx), ctx) as typeof CoverCropDialog });
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.image-crop.dialog': { component: typeof CoverCropDialog } }
}
