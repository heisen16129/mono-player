import type {} from '../image-cropper';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { createCoverEditorService } from './model';
import { selectCoverPath } from '../storage-files/selection';
import type {} from '../storage-files';
import type { Track } from '../../types/music';
import Overlay from './Overlay.vue';
import MenuAction from './MenuAction.vue';
export const name = 'mono.cover-editor';
export const inject = ['mono.image-cropper', 'mono.slots', 'mono.storage-files', 'mono.track-info', 'mono.remote-client'];
export function apply(ctx: Context) {
  const service=createCoverEditorService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));
  ctx.provide('mono.cover-editor.state',service);
  ctx.effect(()=>()=>service.dispose());
  ctx.effect(() => () => ctx['mono.cover-editor.state'].closeCover());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', slot => slot.register({
    kind: 'list', id: name, order: 22, component: withPluginContext(Overlay, ctx), children: { 'cover.search': { kind: 'single' } }, bindings: { trackDialogs: ctx['mono.cover-editor.state'] },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.edit-actions', slot => slot.register({
    kind: 'list', id: name, order: 20, component: MenuAction,
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.cover-editor.state':import('../../types/appDialogs').AppTrackDialogsService}}
