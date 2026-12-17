import type { Context } from '@deepseek-ai/cordis';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import { hostClient, type HostClient } from '../../platform/host/index';
import type { PageHost } from './session';
import { mergeConfigPreview, watchConfigPreview } from '../config/preview';
import { listHostPackages } from '../package-management/packages';
import { createFrontendServiceTransport, type ScopedFrontendServices } from './frontendServices';


export function createPageLifecycleHost(client: HostClient): PageHost {
  return {
    listenRemoteEvents: (activation, listener) => client.listenRemoteEvents(activation.instanceId, listener),
    cancel: (activation, requestId) => client.cancel({ pluginId: activation.pluginId, instanceId: activation.instanceId }, requestId),
    start: pluginId => client.startPage(pluginId),
    ready: (pluginId, instanceId) => client.ready(pluginId, instanceId),
    stop: (pluginId, instanceId) => client.stop(pluginId, instanceId),
    stopped: (pluginId, instanceId) => client.stopped(pluginId, instanceId),
    request: (activation, request) => client.request({ pluginId: activation.pluginId, instanceId: activation.instanceId }, request),
  };
}
export const pluginPageHost = createPageLifecycleHost(hostClient);

/** The builtin page owner watches changes; an isolated page receives only its own signal. */
export function createPluginPageHost(ctx: Pick<Context, 'get'>, pageService?: ScopedFrontendServices): PageHost {
  const gateway=ctx.get('mono.remote-client') as GatewayService;
  return { ...pluginPageHost,
    request: createFrontendServiceTransport(pluginPageHost.request, () => listHostPackages(ctx), pageService),
    configEventValue: (activation,value) => mergeConfigPreview(activation.pluginId,activation.packageRevision,value),
    listenConfig: async (pluginId,changed) => {
      let active=true;
      const subscription=await gateway.subscribe('mono.plugin-manager-host-service','configChanged',value => {
        if(active && value===pluginId)changed();
      });
      void subscription.done.catch(() => {});
      const stopPreview = watchConfigPreview(pluginId,() => { if (active) changed(); });
      return () => { active=false; stopPreview(); void subscription.close().catch(() => {}); };
    },
  };
}
