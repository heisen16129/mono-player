import type * as wallpaper from './wallpaper-remote.json';
import type * as history from './history-remote.json';
import type * as contract from './settings-remote.json';
import type { RemoteNamespace } from './remote-client';

declare module './remote-client' {
  interface RemoteNamespaceMap {
    'mono.wallpaper-engine-access': RemoteNamespace<keyof typeof wallpaper.methods>;
    'mono.search-history-access': RemoteNamespace<keyof typeof history.methods>;
    'mono.settings': RemoteNamespace<keyof typeof contract.methods, keyof typeof contract.events>;
  }
}
