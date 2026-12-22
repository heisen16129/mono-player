import type { Context } from '@deepseek-ai/cordis';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';

const managers = new WeakMap<Context, GatewayService>();

/** The authenticated manager supplies invalidations, not configuration data. */
export function bindClientConfigChanges(ctx: Context, gateway: GatewayService) {
  const root = ctx.root;
  managers.set(root, gateway);
  return () => { if (managers.get(root) === gateway) managers.delete(root); };
}

/** Used by the runtime with the consumer's activation ID, never a plugin argument. */
export async function watchClientConfig(root: Context, pluginId: string, changed: () => void) {
  const gateway = managers.get(root);
  if (!gateway) throw Object.assign(new Error('Configuration events unavailable'), { code: 'UNSUPPORTED' });
  let active = true;
  const subscription = await gateway.subscribe('mono.plugin-manager-host-service', 'configChanged', value => {
    if (active && value === pluginId) changed();
  });
  void subscription.done.catch(() => {});
  return () => { if (active) { active = false; void subscription.close().catch(() => {}); } };
}
