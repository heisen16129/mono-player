import type * as wallpaper from '../../../mono-host/contracts/src/wallpaper-remote.json';
import type * as history from '../../../mono-host/contracts/src/history-remote.json';
import type * as contract from '../../../mono-host/contracts/src/settings-remote.json';
import type { RemoteNamespace } from './remote-client';

declare module './remote-client' {
  interface RemoteNamespaceMap {
    'mono.wallpaper-engine-host-service': RemoteNamespace<keyof typeof wallpaper.methods>;
    'mono.search-history-host-service': RemoteNamespace<keyof typeof history.methods>;
    'mono.settings-host-service': RemoteNamespace<keyof typeof contract.methods, keyof typeof contract.events>;
  }
}
