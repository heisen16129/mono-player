import type {} from '../../image-cropper';
import { withPluginContext } from '../../remote-client/vue';
import { createPlaylistDialogsService } from './model';
import { selectCoverPath } from '../../storage-files/selection';
import type { Track } from '../../../types/music';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../ui-slots';
import type {} from '../../storage-files';
import Overlay from './Overlay.vue';

const name='mono.playlist.cover-crop.dialog';
export function registerCoverCrop(ctx:Context){
const service=createPlaylistDialogsService<Track>(()=>selectCoverPath(ctx['mono.storage-files']));ctx.provide('mono.playlist.cover-crop.dialog.state',service);ctx.effect(()=>()=>service.dispose());
ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:20,component:withPluginContext(Overlay,ctx),bindings:{service}})));
}

declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.playlist.cover-crop.dialog.state':import('../../../types/appDialogs').AppPlaylistDialogsService}}
