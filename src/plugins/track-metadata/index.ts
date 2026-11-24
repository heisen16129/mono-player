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
export const name = 'mono.track-metadata';
export const inject = ['mono.base-dialog', 'mono.default-cover', 'mono.slots', 'mono.storage-files', 'mono.track-info'];
export function apply(ctx: Context) {
  const DialogOverlay = withBaseDialog(Overlay, ctx);

  const OverlayWithDefaultCover = withDefaultCover(DialogOverlay, ctx);

  const service=createTrackDialogsService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));
  ctx.provide('mono.track-metadata.state',service);ctx.effect(()=>()=>service.dispose());
  ctx.effect(() => () => ctx['mono.track-metadata.state'].closeMetadata());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', slot => slot.register({
    kind: 'list', id: name, order: 21, component: OverlayWithDefaultCover, bindings: { trackDialogs: ctx['mono.track-metadata.state'] },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.edit-actions', slot => slot.register({
    kind: 'list', id: name, order: 10, component: MenuAction,
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.track-metadata.state':import('../../types/appDialogs').AppTrackDialogsService}}
