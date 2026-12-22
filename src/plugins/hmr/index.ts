import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import { Context } from '@deepseek-ai/cordis';
import { hmrHost } from '../../plugin-host/hmr-context';
import { createHmrController } from './controller';
import { hostClient } from '../../platform/host/index';

export const name = 'mono.hmr';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const gateway=ctx.get('mono.remote-client') as GatewayService;
  const host = { ...hmrHost(ctx), read: async () => (await hostClient.readProfile()).snapshot };
  let active = true;
  const controller = createHmrController(host, error => console.warn('HMR configuration validation failed; current plugins remain active', error));
  ctx.effect(() => () => { active = false; controller.dispose(); });
  ctx.provide('mono.hmr', { check: () => controller.check() });
  if (host.subscribeCode) ctx.effect(() => host.subscribeCode!(() => controller.codeChanged()));
  if (hostClient.listProfiles) { await controller.check(); return; }
  const subscription = await gateway.subscribe('mono.plugin-manager-host-service','profileChanged',() => { if (active) void controller.check(); });
  if (!active) { await subscription.close(); return; }
  void subscription.done.catch(error => { if(active)console.warn('Profile change subscription failed',error); });
  ctx.effect(() => () => subscription.close());
  await gateway.call('mono.plugin-manager-host-service','watchProfile',{});
  await controller.check();
}
