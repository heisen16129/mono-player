import { createDesktopWindowPlatform } from './desktop';
import { createWebWindowPlatform } from './web';
import { isDesktopCarrier } from '../environment';
import type { WindowPlatform } from './types';

export const windowPlatform: WindowPlatform = isDesktopCarrier() ? createDesktopWindowPlatform() : createWebWindowPlatform();
export const currentWindow = windowPlatform.currentWindow;
export type { WindowClient, WindowPlatform, WindowPoint, WindowSize, CloseRequest, WindowUnlisten } from './types';
