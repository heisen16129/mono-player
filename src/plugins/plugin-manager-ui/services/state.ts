import type { Context, Fiber } from '@deepseek-ai/cordis';
import { listHostPackages } from '../../../plugin-host/package-management/packages';
import { listHostInstances } from '../../../plugin-host/runtime-management/background';
import { createPluginManagerState, type PluginManagerState } from '../state';

const states = new WeakMap<Fiber, PluginManagerState>();

export function getPluginManagerState(ctx: Pick<Context, 'fiber' | 'get' | 'effect' | 'on'>): PluginManagerState {
  const existing = states.get(ctx.fiber);
  if (existing) return existing;
  let packagesRequest: ReturnType<typeof listHostPackages> | undefined;
  const runtime = createPluginManagerState(async () => {
    const request = packagesRequest ??= listHostPackages(ctx);
    const [packages, instances] = await Promise.all([request.catch(error => {
      if (packagesRequest === request) packagesRequest = undefined;
      throw error;
    }), listHostInstances(ctx)]);
    return { packages, instances };
  });
  const state: PluginManagerState = {
    ...runtime,
    refresh() {
      packagesRequest = undefined;
      return runtime.refresh();
    },
  };
  states.set(ctx.fiber, state);
  const refreshInstances = () => { void runtime.refresh().catch(() => {}); };
  ctx.effect(() => () => { states.delete(ctx.fiber); runtime.dispose(); });
  ctx.effect(() => ctx.on('mono/plugins/runtime-changed', refreshInstances));
  ctx.effect(() => ctx.on('mono/plugins/catalog-changed', () => { void state.refresh().catch(() => {}); }));
  refreshInstances();
  return state;
}
