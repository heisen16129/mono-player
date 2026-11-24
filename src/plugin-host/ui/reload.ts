import type { BuiltinRuntime } from '../loader/runtime';
import type { Activation, LifecycleBridge } from '../loader/types';

export interface ReloadBridge {
  beginReload(instances: { pluginId: string; instanceId: string; revision: string }[]): Promise<{ fullReload: boolean; token?: string; stop: string[] }>;
  commitReload(token: string): Promise<{ activations: Activation[]; order: string[]; includePaths: string[]; snapshot: unknown }>;
  cancelReload(token: string): Promise<void>;
}
export interface ApplicationEntries { activations: Activation[]; mounted: Set<string>; replacements?: Set<string> }
export async function retireEntry(runtime: BuiltinRuntime, bridge: LifecycleBridge, state: ApplicationEntries, activation: Activation) {
  const id = activation.manifest.id;
  if (state.mounted.has(id)) await runtime.unmount(id);
  else {
    try { await bridge.stop(id, activation.instanceId); await bridge.stopped(id, activation.instanceId); }
    catch (error) { if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'PLUGIN_DISABLED') throw error; }
  }
  state.mounted.delete(id);
}
export async function reloadApplicationTree(options: {
  state: ApplicationEntries; runtime: BuiltinRuntime; bridge: LifecycleBridge & Partial<ReloadBridge>;
  mount(activation: Activation): Promise<void>; disposed(): boolean;
}): Promise<{ handled: boolean; snapshot?: unknown }> {
  const { state, runtime, bridge } = options;
  if (!bridge.beginReload || !bridge.commitReload || !bridge.cancelReload) return { handled: false };
  const plan = await bridge.beginReload(state.activations.map(activation => ({ pluginId: activation.manifest.id, instanceId: activation.instanceId, revision: activation.packageRevision })));
  if (plan.fullReload) return { handled: false };
  if (!plan.token) throw new Error('Subtree reload did not provide a host token');
  let replacements: Activation[] = [];
  try {
    if (options.disposed()) { await bridge.cancelReload(plan.token); return { handled: true }; }
    for (const id of plan.stop) {
      const activation = state.activations.find(activation => activation.manifest.id === id);
      if (activation) await retireEntry(runtime, bridge, state, activation);
    }
    if (options.disposed()) { await bridge.cancelReload(plan.token); return { handled: true }; }
    const next = await bridge.commitReload(plan.token);
    replacements = next.activations;
    state.replacements = new Set(replacements.map(activation => activation.manifest.id));
    state.activations = [...state.activations.filter(activation => !plan.stop.includes(activation.manifest.id)), ...replacements]
      .sort((a,b) => next.order.indexOf(a.manifest.id)-next.order.indexOf(b.manifest.id));
    await runtime.reconcileIncludes(next.includePaths);
    for (const activation of replacements) {
      if (options.disposed()) break;
      await options.mount(activation);
    }
    return { handled: true, snapshot: next.snapshot };
  } catch (error) {
    await bridge.cancelReload(plan.token).catch(() => {});
    const failures: unknown[] = [error];
    for (const activation of [...replacements].reverse()) {
      try { await retireEntry(runtime, bridge, state, activation); } catch (cleanup) { failures.push(cleanup); }
    }
    if (failures.length > 1) throw new AggregateError(failures, 'Subtree reload and cleanup failed');
    throw error;
  } finally {
    state.replacements = undefined;
  }
}
