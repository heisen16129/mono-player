import type { LayoutService } from '../../../packages/plugin-contracts/src/ui-layout';
import { mainWindow } from '../../platform/mainWindow';

export async function requestWindowClose(layout: LayoutService | undefined, closeAction: string, startupFailed = false) {
  if (!mainWindow.isAvailable()) return;
  if (startupFailed) { await mainWindow.destroy(); return; }
  if (!layout) { await mainWindow.close(); return; }
  if (closeAction === 'tray') await layout.hideToTray();
  else await layout.exitApp();
}
