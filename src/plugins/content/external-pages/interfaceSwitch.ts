import type { GatewayService } from '../../../../packages/plugin-contracts/src/gateway';
import type { InterfaceSwitchRequest } from './catalog';

export const INTERFACE_SWITCH_SERVICE = 'mono.interface-switch-host-service';

export function bindInterfaceSwitch(gateway: GatewayService, actions: {
  switchInterface(request: InterfaceSwitchRequest): Promise<void>;
  restoreDefaultInterface(expectedPluginId: string): boolean;
}) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let close: (() => Promise<void>) | undefined;

  async function connect() {
    try {
      const remote = await gateway.resolve(INTERFACE_SWITCH_SERVICE, { signal });
      close = remote.close;
      const switchSubscription = await remote.subscribe('switchInterfaceRequested', async data => {
        if (signal.aborted || !data || typeof data !== 'object') return;
        const { pluginId, revision, slotId } = data as Record<string, unknown>;
        if (typeof pluginId !== 'string' || typeof revision !== 'string' || typeof slotId !== 'string') return;
        try { await actions.switchInterface({ pluginId, revision, slotId }); }
        catch (error) { console.warn('[Mono] Could not switch the plugin homepage', error); }
      }, { signal });
      const restoreSubscription = await remote.subscribe('restoreDefaultRequested', data => {
        if (signal.aborted || !data || typeof data !== 'object') return;
        const { expectedPluginId } = data as Record<string, unknown>;
        if (typeof expectedPluginId !== 'string') return;
        try { actions.restoreDefaultInterface(expectedPluginId); }
        catch (error) { console.warn('[Mono] Could not restore the default homepage', error); }
      }, { signal });
      close = async () => {
        await Promise.allSettled([switchSubscription.close(), restoreSubscription.close()]);
        await remote.close();
      };
      if (!signal.aborted) await Promise.race([switchSubscription.done, restoreSubscription.done]);
    } catch (error) {
      if (!signal.aborted) console.warn('[Mono] Interface switch event connection unavailable', error);
    } finally {
      await close?.().catch(() => {});
      close = undefined;
      if (!signal.aborted) retry = setTimeout(() => { void connect(); }, 1000);
    }
  }
  void connect();
  return async () => {
    lifetime.abort();
    clearTimeout(retry);
    await close?.().catch(() => {});
  };
}
