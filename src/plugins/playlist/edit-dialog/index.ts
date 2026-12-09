import { withPluginContext } from '../../remote-client/vue';
import { withBaseDialog } from '../../base-dialog/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../ui-slots';
import type {} from '../../storage-files';
import type {} from '.';
import { withArtwork } from '../../../composables/useArtworkResource';
import Overlay from './Overlay.vue';
import { createPlaylistDialogsService } from './model';
import { selectCoverPath } from '../../storage-files/selection';
import type { Track } from '../../../types/music';
const name='mono.playlist.edit.dialog';
export function registerEditDialog(ctx:Context){
  const DialogOverlay = withBaseDialog(Overlay, ctx);

const service=createPlaylistDialogsService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));ctx.provide('mono.playlist.edit.dialog.state',service);ctx.effect(()=>()=>service.dispose());
ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:20,component:withArtwork(withPluginContext(DialogOverlay,ctx),ctx),bindings:{service}})));
}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.playlist.edit.dialog.state':import('../../../types/appDialogs').AppPlaylistDialogsService}}

