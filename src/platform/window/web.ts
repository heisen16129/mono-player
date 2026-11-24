import type { WindowPlatform } from './types';

export function createWebWindowPlatform(): WindowPlatform {
  const unsupported = async (): Promise<never> => { throw Object.assign(new Error('浏览器不支持此原生窗口操作'), { code: 'UNSUPPORTED' }); };
  return {
    capabilities: Object.freeze({ fullscreen: Boolean(document.fullscreenEnabled), nativeControls: false }),
    currentWindow: {
      isMaximized: async () => false,
      isFullscreen: async () => Boolean(document.fullscreenElement),
      setFullscreen: async enabled => { if (enabled) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); },
      maximize: unsupported, unmaximize: unsupported, toggleMaximize: unsupported, minimize: unsupported,
      startDragging: unsupported, close: unsupported, destroy: unsupported,
      outerPosition: unsupported, innerPosition: unsupported,
      innerSize: async () => ({ width: window.innerWidth, height: window.innerHeight }),
      setIgnoreCursorEvents: unsupported,
      onCloseRequested: async () => () => {}, onMoved: async () => () => {},
    },
    cursorPosition: unsupported,
  };
}
