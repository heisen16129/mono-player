import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import AutoScanSetting from './AutoScanSetting.vue';
import { createAutoScan } from './autoScan';
import { withPluginContext } from '../remote-client/vue';
import FolderScanAction from './FolderScanAction.vue';
import { withBaseDialog } from '../base-dialog/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import type {} from '../playlist/edit-dialog';
import { withArtwork } from '../../composables/useArtworkResource';
import Overlay from './Overlay.vue';
import { createScanDialogService } from './model';
import { selectFolderPath } from '../storage-files/selection';
export const name='mono.scan.dialog';
export const inject=clientInject(monoClientPackage);
export async function apply(ctx:Context){
  const monitor=createAutoScan(ctx['mono.library'],ctx['mono.settings-loading']);
  ctx.effect(()=>()=>monitor.dispose());
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('settings.general.extensions',slot=>slot.register({kind:'list',id:name+'.auto-scan',order:40,component:AutoScanSetting,bindings:{monitor}})));

  const DialogOverlay = withBaseDialog(Overlay, ctx);

const service=createScanDialogService((title,signal)=>selectFolderPath(ctx['mono.storage-files'],title,signal));ctx.provide('mono.scan.dialog.state',service);ctx.effect(()=>()=>service.dispose());
ctx.effect(()=>ctx['mono.slots'].whenDeclared('library.folder-actions',slot=>slot.register({kind:'list',id:name,order:10,component:FolderScanAction,bindings:{service}})));
ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:20,component:withPluginContext(withArtwork(DialogOverlay,ctx),ctx),bindings:{service}})));
}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.scan.dialog.state':import('../../../packages/plugin-contracts/src/scan-dialog').ScanDialogService}}
