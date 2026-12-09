import type { Context } from '@deepseek-ai/cordis';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import type { SlotProps } from '../../../packages/plugin-contracts/src/ui-slots';
import { hostClient } from '../../platform/host';

export function listenForMainViewRequests(ctx: Context) {
  const gateway = ctx.get('mono.application.context')?.get('mono.remote-client') as GatewayService | undefined;
  if (!hostClient.capabilities.nativeWindows || !gateway) return;
  const subscription = new AbortController();
  const { signal } = subscription;
  const service = 'mono.desktop-lyrics-host-service';
  const report = (error: unknown) => { if (!signal.aborted) console.warn('Main view request failed', error); };
  let pending = Promise.resolve();
  const read = () => {
    pending = pending.then(async () => {
      if (signal.aborted) return;
      const request = await gateway.call<{ key: string; params?: SlotProps } | null>(service, 'takeMainView', {}, { signal });
      if (!signal.aborted && request) ctx.get('mono.navigation')?.open(request.key, request.params);
    }).catch(report);
  };
  void gateway.subscribe(service, 'mainViewRequested', read, { signal }).then(async listener => {
    if (signal.aborted) { await listener.close(); return; }
    signal.addEventListener('abort', () => { void listener.close().catch(() => {}); }, { once: true });
    read();
    await listener.done;
  }).catch(report);
  return () => subscription.abort();
}
