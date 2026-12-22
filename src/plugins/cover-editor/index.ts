import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { createCoverOpenAction } from './open';
import { usePlayerStore } from '../../stores/player';
import { getErrorMessage } from '../../utils/error';
import { registerTrackMenuSetting } from './settings-ui';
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
export const name = 'mono.change-cover.dialog';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerTrackMenuSetting(ctx);
  const service=createCoverEditorService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));
  const opening = createCoverOpenAction(service, ctx['mono.track-info'], error => { usePlayerStore().error = getErrorMessage(error); });
  ctx.effect(() => () => opening.dispose());
  ctx.provide('mono.change-cover.dialog.state',service);
  ctx.effect(()=>()=>service.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', slot => slot.register({
    kind: 'list', id: name, order: 22, component: withPluginContext(Overlay, ctx), children: { 'cover.search': { kind: 'single' } }, bindings: { trackDialogs: service },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', slot => slot.register({
    kind: 'list', id: name, order: 80, component: withPluginContext(MenuAction, ctx), bindings: { openCover: opening.open },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.change-cover.dialog.state':import('../../types/appDialogs').AppTrackDialogsService}}
