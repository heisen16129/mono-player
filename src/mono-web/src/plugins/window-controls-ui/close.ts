import { mainWindow } from '../../platform/mainWindow';

export function closeRecoveryWindow(startupFailed: boolean) {
  return startupFailed ? mainWindow.destroy() : mainWindow.close();
}
