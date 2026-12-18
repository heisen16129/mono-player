import type { Context, Fiber } from '@deepseek-ai/cordis';
import { listHostPackages } from '../../../plugin-host/package-management/packages';
import type {} from '../../../plugin-host/runtime-management/instances';
import { createPluginManagerState, type PluginManagerState } from '../state';

const states = new WeakMap<Fiber, PluginManagerState>();

export function getPluginManagerState(ctx: Pick<Context, 'fiber' | 'get' | 'effect' | 'on'>): PluginManagerState {
  const existing = states.get(ctx.fiber);
  if (existing) return existing;
  const instances = ctx.get('mono.runtime-instances');
  let packagesRequest: ReturnType<typeof listHostPackages> | undefined;
  const runtime = createPluginManagerState(async () => {
    const request = packagesRequest ??= listHostPackages(ctx);
    const packages = await request.catch(error => {
      if (packagesRequest === request) packagesRequest = undefined;
      throw error;
    });
    return { packages, instances: instances?.getSnapshot() ?? [] };
  });
  const state: PluginManagerState = {
    ...runtime,
    refresh() {
      packagesRequest = undefined;
      instances?.refresh();
      return runtime.refresh();
    },
  };
  states.set(ctx.fiber, state);
  const refreshInstances = () => { void runtime.refresh().catch(() => {}); };
  ctx.effect(() => () => { states.delete(ctx.fiber); runtime.dispose(); });
  if (instances) ctx.effect(() => instances.subscribe(refreshInstances));
  ctx.effect(() => ctx.on('mono/plugins/catalog-changed', () => {
    packagesRequest = undefined;
    refreshInstances();
  }));
  refreshInstances();
  return state;
}
