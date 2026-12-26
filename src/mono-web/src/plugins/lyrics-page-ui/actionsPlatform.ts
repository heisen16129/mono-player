import { currentWindow, windowPlatform } from '../../platform/window';
import type { LyricsPageEnvironment } from './actions';
export function lyricsPageEnvironment():LyricsPageEnvironment {
  return {fullscreen:windowPlatform.capabilities.fullscreen,nativeControls:windowPlatform.capabilities.nativeControls,
    isFullscreen:()=>currentWindow.isFullscreen(),setFullscreen:value=>currentWindow.setFullscreen(value),
    isMaximized:()=>currentWindow.isMaximized(),maximize:()=>currentWindow.maximize(),unmaximize:()=>currentWindow.unmaximize(),
    settle:()=>new Promise(resolve=>setTimeout(resolve,40)),
  };
}
