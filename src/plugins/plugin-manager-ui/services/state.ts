import type { Context, Fiber } from '@deepseek-ai/cordis';
import { listHostPackages } from '../../../plugin-host/package-management/packages';
import { listHostInstances } from '../../../plugin-host/runtime-management/background';
import { createPluginManagerState, type PluginManagerState } from '../state';

const states = new WeakMap<Fiber, PluginManagerState>();

export function getPluginManagerState(ctx: Pick<Context, 'fiber' | 'get' | 'effect' | 'on'>): PluginManagerState {
  const existing = states.get(ctx.fiber);
  if (existing) return existing;
  const state = createPluginManagerState(async () => {
    const [packages, instances] = await Promise.all([listHostPackages(ctx), listHostInstances(ctx)]);
    return { packages, instances };
  });
  states.set(ctx.fiber, state);
  const refresh = () => { void state.refresh().catch(() => {}); };
  ctx.effect(() => () => { states.delete(ctx.fiber); state.dispose(); });
  ctx.effect(() => ctx.on('mono/plugins/runtime-changed', refresh));
  refresh();
  return state;
}
