import { withBaseDialog } from '../base-dialog/vue';
import type {} from '../folder-cover';
import { withDefaultCover } from '../default-cover/vue';
import {withPluginContext} from '../remote-client/vue';
import { createPlaylistDialogsService } from './model';
import { selectCoverPath } from '../storage-files/selection';
import type { Track } from '../../types/music';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import { withArtwork } from '../../composables/useArtworkResource';
import Overlay from './Overlay.vue';

export const name='mono.add-to-playlist-dialog';
export const inject=['mono.base-dialog', 'mono.folder-cover', 'mono.default-cover', 'mono.slots','mono.storage-files', 'mono.playlist-dialog.state'];
export function apply(ctx:Context){
  const DialogOverlay = withBaseDialog(Overlay, ctx);

  const OverlayWithDefaultCover = withDefaultCover(DialogOverlay, ctx);

const service=createPlaylistDialogsService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));ctx.provide('mono.add-to-playlist-dialog.state',service);ctx.effect(()=>()=>service.dispose());
ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:20,component:withArtwork(withPluginContext(OverlayWithDefaultCover,ctx),ctx),bindings:{service}})));
}

declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.add-to-playlist-dialog.state':import('../../types/appDialogs').AppPlaylistDialogsService}}
