import { withBaseDialog } from '../base-dialog/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import type {} from '../playlist-dialog';
import { withArtwork } from '../../composables/useArtworkResource';
import Overlay from './Overlay.vue';
import { createPlaylistDialogsService } from './model';
import { selectCoverPath } from '../storage-files/selection';
import type { Track } from '../../types/music';
export const name='mono.playlist-dialog';
export const inject=['mono.base-dialog', 'mono.slots','mono.storage-files'];
export function apply(ctx:Context){
  const DialogOverlay = withBaseDialog(Overlay, ctx);

const service=createPlaylistDialogsService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));ctx.provide('mono.playlist-dialog.state',service);ctx.effect(()=>()=>service.dispose());
ctx.effect(()=>ctx.on('mono/playlist/create-requested',()=>service.openCreate()));
ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:20,component:withArtwork(DialogOverlay,ctx),bindings:{service}})));
}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.playlist-dialog.state':import('../../types/appDialogs').AppPlaylistDialogsService}}

declare module '@deepseek-ai/cordis/lib/types/events'{interface Events{'mono/playlist/create-requested':()=>void}}
