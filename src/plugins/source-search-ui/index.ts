import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withBaseDialog } from '../base-dialog/vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../search-input';
import { withDefaultCover } from '../default-cover/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { withArtwork } from '../../composables/useArtworkResource';
import { createSourceSearchUI } from './model';
import type { SourceSearchUIService } from './types';
import Overlay from './Overlay.vue';

export const name = 'mono.source-search.dialog';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const DialogOverlay = withBaseDialog(Overlay, ctx);

  const OverlayWithDefaultCover = withDefaultCover(DialogOverlay, ctx);

  const searchUI = createSourceSearchUI();
  ctx.provide(name, searchUI);
  ctx.effect(() => () => searchUI.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.dialogs', slot => slot.register({
    kind: 'list', id: name, order: 24, component: withPluginContext(withArtwork(OverlayWithDefaultCover, ctx), ctx), bindings: { searchUI },
  })));
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.source-search.dialog': SourceSearchUIService }
}
