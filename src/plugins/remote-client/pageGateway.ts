import type { GatewayService, GatewayHandle, GatewayCallOptions } from '../../../packages/plugin-contracts/src/gateway';
import type { PageClient } from '../connection/client';
import { HostCallError } from '../connection/client';
import { createRemoteServices } from './services';

/** Isolated pages receive a consumer-only gateway bound to their connection. */
export function createPageGateway(client: PageClient): GatewayService {
  let active = true;
  const handles = new Set<GatewayHandle>();
  const services = createRemoteServices(client);
  client.onClose?.(() => {
    active = false;
    for (const handle of [...handles]) void handle.close().catch(() => {});
  });
  const gateway: GatewayService = {
    async resolve(serviceId, options) {
      if (!active) throw new HostCallError('PLUGIN_DISABLED', 'Page gateway is closed');
      const remote = await services.resolve(serviceId, options);
      if (!active) {
        await remote.close().catch(() => {});
        throw new HostCallError('PLUGIN_DISABLED', 'Page gateway is closed');
      }
      const handle: GatewayHandle = { ...remote, close() { handles.delete(handle); return remote.close(); } };
      handles.add(handle);
      return handle;
    },
    async call<T>(serviceId: string, method: string, params: unknown, options?: GatewayCallOptions) {
      const remote = await gateway.resolve(serviceId, options);
      try { return await remote.call<T>(method, params, options); }
      finally { await remote.close(); }
    },
    async subscribe(serviceId, topic, listener, options) {
      const remote = await gateway.resolve(serviceId, options);
      try {
        const subscription = await remote.subscribe(topic, listener, options);
        const done = subscription.done.finally(() => remote.close());
        void done.catch(() => {});
        return { activate: subscription.activate, close: async () => { try { await subscription.close(); } finally { await remote.close(); } }, done };
      } catch (error) { await remote.close(); throw error; }
    },
  };
  return gateway;
}
