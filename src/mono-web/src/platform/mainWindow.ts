import { hostClient } from './host/index';
import { currentWindow } from './window/index';

/** Native main-window operations shared by the layout and host recovery UI. */
export const mainWindow = {
  isAvailable: () => hostClient.capabilities.nativeWindows,
  isMaximized: () => currentWindow.isMaximized(),
  destroy: () => currentWindow.destroy(),
  close: () => currentWindow.close(),
  minimize: () => currentWindow.minimize(),
  toggleMaximize: () => currentWindow.toggleMaximize(),
  startDragging: () => currentWindow.startDragging(),
};
