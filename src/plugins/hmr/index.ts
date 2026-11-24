import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import { Context } from '@deepseek-ai/cordis';
import { hmrHost } from '../../plugin-host/hmr-context';
import { createHmrController } from './controller';

export const name = 'mono.hmr';
export const inject = ['mono.gateway'];
export async function apply(ctx: Context) {
  const gateway=ctx.get('mono.gateway') as GatewayService;
  const host = { ...hmrHost(ctx), read: async () => (await gateway.call<{snapshot:unknown}>('mono.plugin-manager-service','readProfile',{})).snapshot };
  let active = true;
  const controller = createHmrController(host, error => console.warn('HMR configuration validation failed; current plugins remain active', error));
  ctx.effect(() => () => { active = false; controller.dispose(); });
  ctx.provide('mono.hmr', { check: () => controller.check() });
  if (host.subscribeCode) ctx.effect(() => host.subscribeCode!(() => controller.codeChanged()));
  const subscription = await gateway.subscribe('mono.plugin-manager-service','profileChanged',() => { if (active) void controller.check(); });
  if (!active) { await subscription.close(); return; }
  void subscription.done.catch(error => { if(active)console.warn('Profile change subscription failed',error); });
  ctx.effect(() => () => subscription.close());
  await gateway.call('mono.plugin-manager-service','watchProfile',{});
  await controller.check();
}
