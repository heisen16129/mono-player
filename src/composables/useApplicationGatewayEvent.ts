import { watch, type ShallowRef } from 'vue';
import type { RemoteContext } from '../plugins/remote-client/service';
import type { GatewayService } from '../../packages/plugin-contracts/src/gateway';

/** Bind event delivery and cleanup to the current application plugin identity. */
export function useApplicationGatewayEvent<T>(context: ShallowRef<RemoteContext | undefined>, topic: string,
  receive: (value: T) => void | Promise<void>, readInitial?: (gateway: GatewayService) => Promise<T>) {
  return watch(context, (ctx, _, cleanup) => {
    if (!ctx) return;
    let active = true, revision = 0;
    let close: (() => Promise<void>) | undefined;
    cleanup(() => { active = false; void close?.().catch(() => {}); });
    const gateway = ctx.get('mono.gateway') as GatewayService;
    void (async () => {
      const subscription = await gateway.subscribe('mono.desktop-access', topic, value => {
        revision++;
        if (active) return receive(value as T);
      });
      close = () => subscription.close();
      if (!active) { await close(); return; }
      const before = revision;
      if (readInitial) {
        const value = await readInitial(gateway);
        if (active && revision === before) await receive(value);
      }
      await subscription.done;
    })().catch(error => { if (active) console.warn(`Application event ${topic} failed`, error); });
  }, { immediate: true, flush: 'sync' });
}
