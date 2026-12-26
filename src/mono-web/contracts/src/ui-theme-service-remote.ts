import type * as contract from '../../../mono-host/contracts/src/ui-theme-service-remote.json';
import type { RemoteNamespace } from './remote-client';
declare module './remote-client' {
  interface RemoteNamespaceMap {
    'mono.ui-theme-host-service': RemoteNamespace<keyof typeof contract.methods,keyof typeof contract.events>;
  }
}
