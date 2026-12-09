import type * as contract from './desktop-remote.json';
import type { RemoteNamespace } from './remote-client';
declare module './remote-client' {
  interface RemoteNamespaceMap { 'mono.desktop-lyrics-host-service': RemoteNamespace<keyof typeof contract.methods, keyof typeof contract.events> }
}
export interface DesktopWindowSize {width:number;height:number;preserveCenter:boolean}
export interface DesktopLyricsWindow {resize(size:DesktopWindowSize):Promise<void>}
