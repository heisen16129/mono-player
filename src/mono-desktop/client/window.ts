import { getCurrentWindow, cursorPosition } from '@tauri-apps/api/window';
import type { WindowPlatform } from '../../mono-web/src/platform/window/types';

export function createDesktopWindowPlatform(native = { getCurrentWindow, cursorPosition }): WindowPlatform {
  return {
    capabilities: Object.freeze({ fullscreen: true, nativeControls: true }),
    currentWindow: {
      isMaximized: () => native.getCurrentWindow().isMaximized(),
      isFullscreen: () => native.getCurrentWindow().isFullscreen(),
      setFullscreen: enabled => native.getCurrentWindow().setFullscreen(enabled),
      maximize: () => native.getCurrentWindow().maximize(),
      unmaximize: () => native.getCurrentWindow().unmaximize(),
      toggleMaximize: () => native.getCurrentWindow().toggleMaximize(),
      minimize: () => native.getCurrentWindow().minimize(),
      startDragging: () => native.getCurrentWindow().startDragging(),
      close: () => native.getCurrentWindow().close(),
      destroy: () => native.getCurrentWindow().destroy(),
      outerPosition: async () => { const { x, y } = await native.getCurrentWindow().outerPosition(); return { x, y }; },
      innerPosition: async () => { const { x, y } = await native.getCurrentWindow().innerPosition(); return { x, y }; },
      innerSize: async () => { const { width, height } = await native.getCurrentWindow().innerSize(); return { width, height }; },
      setIgnoreCursorEvents: ignore => native.getCurrentWindow().setIgnoreCursorEvents(ignore),
      onCloseRequested: listener => native.getCurrentWindow().onCloseRequested(request => listener({ preventDefault: () => request.preventDefault() })),
      onMoved: listener => native.getCurrentWindow().onMoved(() => listener()),
    },
    cursorPosition: async () => { const { x, y } = await native.cursorPosition(); return { x, y }; },
  };
}
