import { withBaseDialog } from '../base-dialog/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import type {} from '../playlist-dialog';
import { withArtwork } from '../../composables/useArtworkResource';
import Overlay from './Overlay.vue';
import { createScanDialogService } from './model';
import { selectFolderPath } from '../storage-files/selection';
export const name='mono.scan-dialog';
export const inject=['mono.base-dialog', 'mono.slots','mono.storage-files'];
export function apply(ctx:Context){
  const DialogOverlay = withBaseDialog(Overlay, ctx);

const service=createScanDialogService((title,signal)=>selectFolderPath(ctx['mono.storage-files'],title,signal));ctx.provide('mono.scan-dialog.state',service);ctx.effect(()=>()=>service.dispose());
ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:20,component:withArtwork(DialogOverlay,ctx),bindings:{service}})));
}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.scan-dialog.state':import('../../../packages/plugin-contracts/src/scan-dialog').ScanDialogService}}
