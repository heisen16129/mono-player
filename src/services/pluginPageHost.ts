import type { Context } from '@deepseek-ai/cordis';
import type { GatewayService } from '../../packages/plugin-contracts/src/gateway';
import { hostClient, type HostClient } from '../platform/host';
import type { PageHost } from '../plugin-host/pages/session';

export const startLyricsSettings = (pluginId: string) => hostClient.startPage(pluginId, 'settings');
export const startLyricsPreview = (pluginId: string) => hostClient.startPage(pluginId, 'preview');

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
export function createPluginPageHost(ctx: Pick<Context, 'get'>): PageHost {
  const gateway=ctx.get('mono.gateway') as GatewayService;
  return { ...pluginPageHost,
    listenConfig: async (pluginId,changed) => {
      let active=true;
      const subscription=await gateway.subscribe('mono.plugin-manager-service','configChanged',value => {
        if(active && value===pluginId)changed();
      });
      void subscription.done.catch(() => {});
      return () => { active=false; void subscription.close().catch(() => {}); };
    },
  };
}
