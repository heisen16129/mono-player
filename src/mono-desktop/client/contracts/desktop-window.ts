import type * as presentation from '../../../mono-host/contracts/src/desktop-remote.json';
import type * as windowContract from '../../src/plugins/window/remote.json';
import type * as trayContract from '../../src/plugins/tray/remote.json';
import type { RemoteNamespace } from '../../../mono-web/contracts/src/remote-client';
declare module '../../../mono-web/contracts/src/remote-client' {
  interface RemoteNamespaceMap {
    'mono.desktop-lyrics-host-service': RemoteNamespace<keyof typeof presentation.methods, keyof typeof presentation.events>;
    'mono.window-desktop-service': RemoteNamespace<keyof typeof windowContract.methods, keyof typeof windowContract.events>;
    'mono.tray-desktop-service': RemoteNamespace<keyof typeof trayContract.methods, keyof typeof trayContract.events>;
  }
}
export interface DesktopWindowSize {width:number;height:number;preserveCenter:boolean}
export interface DesktopLyricsWindow {resize(size:DesktopWindowSize):Promise<void>}
