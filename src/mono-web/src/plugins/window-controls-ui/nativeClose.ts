import { currentWindow } from '../../platform/window';
import { mainWindow } from '../../platform/mainWindow';
import { createWindowCloseEvents } from './closeEvents';
export const windowCloseEvents = createWindowCloseEvents(mainWindow.isAvailable, listener => currentWindow.onCloseRequested(listener));
