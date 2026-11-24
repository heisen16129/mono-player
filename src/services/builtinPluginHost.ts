import { hostClient, type HostClient } from '../platform/host';
import type { ReloadBridge } from '../plugin-host/ui/reload';
import type { Activation, LifecycleBridge } from '../plugin-host/loader/types';
import type { HostRequest } from '../../packages/plugin-contracts/src';

export function createBuiltinPluginHost(client: HostClient): LifecycleBridge & ReloadBridge & {
  bootstrap(): Promise<Activation[]>;
  request(activation: Activation, request: HostRequest): Promise<unknown>;
} {
  return {
    beginReload: instances => client.beginReload(instances),
    commitReload: token => client.commitReload(token),
    cancelReload: token => client.cancelReload(token),
    bootstrap: () => client.bootstrap('startup'),
    ready: (pluginId, instanceId) => client.ready(pluginId, instanceId),
    waiting: (pluginId, instanceId) => client.waiting(pluginId, instanceId),
    stop: (pluginId, instanceId) => client.stop(pluginId, instanceId),
    stopped: (pluginId, instanceId) => client.stopped(pluginId, instanceId),
    cancel: (activation, requestId) => client.cancel({ pluginId: activation.manifest.id, instanceId: activation.instanceId }, requestId),
    request: (activation, request) => client.request({ pluginId: activation.manifest.id, instanceId: activation.instanceId }, request),
  };
}
export const builtinPluginHost = createBuiltinPluginHost(hostClient);
export const bootstrapApplication = () => hostClient.bootstrap('application');
export const bootstrapDesktop = () => hostClient.bootstrap('desktop');
export const bootstrapTray = () => hostClient.bootstrap('tray');
export const restoreBuiltinConfiguration = () => hostClient.restoreBuiltinConfiguration();
