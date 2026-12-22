import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withPluginContext } from '../remote-client/vue';
import { registerTrackMenuSetting } from './settings-ui';
import { withBaseDialog } from '../base-dialog/vue';
import { withDefaultCover } from '../default-cover/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { createTrackDialogsService } from './dialogModel';
import { selectCoverPath } from '../storage-files/selection';
import type {} from '../storage-files';
import type { Track } from '../../types/music';
import Overlay from './Overlay.vue';
import MenuAction from './MenuAction.vue';
export const name = 'mono.track-metadata.dialog';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerTrackMenuSetting(ctx);
  const DialogOverlay = withBaseDialog(Overlay, ctx);

  const OverlayWithDefaultCover = withDefaultCover(DialogOverlay, ctx);

  const service=createTrackDialogsService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));
  ctx.provide('mono.track-metadata.dialog.state',service);ctx.effect(()=>()=>service.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', slot => slot.register({
    kind: 'list', id: name, order: 21, component: withPluginContext(OverlayWithDefaultCover, ctx), bindings: { trackDialogs: service },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', slot => slot.register({
    kind: 'list', id: name, order: 70, component: withPluginContext(MenuAction, ctx), bindings: { dialogs: service },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.track-metadata.dialog.state':import('../../types/appDialogs').AppTrackDialogsService}}
