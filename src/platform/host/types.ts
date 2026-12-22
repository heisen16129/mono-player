import type { HostCapabilities } from './capabilities';
import type { HostRequest } from '../../../packages/plugin-contracts/src';
import type { RemoteEventPush } from '../../../packages/plugin-contracts/src/remote-event-push';
import type { ClientAdmission } from '../../plugin-host/loader/client';
import type { Activation } from '../../plugin-host/loader/types';
import type { BuiltinProfile } from '../../plugin-host/boot/profile';
import type { ReloadBridge } from '../../plugin-host/ui/reload';

export interface HostIdentity { pluginId: string; instanceId: string }
export type HostScope = 'application' | 'desktop' | 'tray';
export interface HostConnectionStatus {
  state: 'connecting' | 'connected' | 'reconnecting' | 'unavailable' | 'unauthorized' | 'disconnected' | 'stopped';
  message: string;
  generation?: number;
  attempt?: number;
  retryAt?: number;
}

/** Host control plane. Business services remain behind the service gateway. */
export interface HostClient extends ReloadBridge {
  readonly connectionStatus?: HostConnectionStatus;
  onConnectionStatus?(listener: (status: HostConnectionStatus) => void): () => void;
  reconnect?(): void;
  readonly capabilities: HostCapabilities;
  bootstrap(scope: HostScope): Promise<Activation[]>;
  admitClient?(pluginId: string, moduleId: string, packageRevision: string): Promise<ClientAdmission>;
  readClientResource?(admission: ClientAdmission, name: string): Promise<number[] | Uint8Array>;
  ready(pluginId: string, instanceId: string): Promise<void>;
  waiting(pluginId: string, instanceId: string): Promise<void>;
  stop(pluginId: string, instanceId: string): Promise<void>;
  stopped(pluginId: string, instanceId: string): Promise<void>;
  request(identity: HostIdentity, request: HostRequest): Promise<unknown>;
  cancel(identity: HostIdentity, requestId: string): Promise<void>;
  listenRemoteEvents(session: string, listener: (frame: RemoteEventPush) => void): Promise<() => void>;
  readProfile(name?: string): Promise<BuiltinProfile>;
  listProfiles?(): Promise<import('../../plugin-host/boot/profile').ProfileSelection>;
  selectProfile?(name: string): Promise<import('../../plugin-host/boot/profile').ProfileSelection>;
  restoreBuiltinConfiguration(): Promise<void>;
}
