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
import { hostClient } from '../../platform/host';
import { preferredLocale } from '../ui-language/locale';
import type {} from '../notifications';
export const name='mono.scan.dialog';
export const inject=['mono.base.dialog', 'mono.slots','mono.storage-files', 'mono.library', 'mono.remote-client'];
export async function apply(ctx:Context){
  const monitor=createAutoScan(ctx['mono.library'],ctx['mono.settings-loading']);
  ctx.effect(()=>()=>monitor.dispose());
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('settings.general.extensions',slot=>slot.register({kind:'list',id:name+'.auto-scan',order:40,component:AutoScanSetting,bindings:{monitor}})));

  const DialogOverlay = withBaseDialog(Overlay, ctx);

const service=createScanDialogService((title,signal)=>selectFolderPath(ctx['mono.storage-files'],title,signal));ctx.provide('mono.scan.dialog.state',service);ctx.effect(()=>()=>service.dispose());
  ctx.effect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    void hostClient.listenLibraryPickerErrors?.(code => {
      if (!active) return;
      const english = preferredLocale.value === 'en-US';
      const message = code === 'Conflict'
        ? (english ? 'A scan is already running. Try again when it finishes.' : '已有扫描任务，请等它结束后再试。')
        : (english ? 'Could not scan the selected folder.' : '无法扫描所选文件夹。');
      ctx.get('mono.notifications')?.showNotification({ message, type:'error' });
    }).then(unlisten => { if (active) stop = unlisten; else unlisten(); }).catch(() => {});
    return () => { active = false; stop?.(); };
  });
ctx.effect(()=>ctx['mono.slots'].whenDeclared('library.folder-actions',slot=>slot.register({kind:'list',id:name,order:10,component:FolderScanAction,bindings:{service}})));
ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:20,component:withPluginContext(withArtwork(DialogOverlay,ctx),ctx),bindings:{service}})));
}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.scan.dialog.state':import('../../../packages/plugin-contracts/src/scan-dialog').ScanDialogService}}
