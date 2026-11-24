import type { Context, RemoteApi } from './context.js';
import type { CatalogItem } from './catalog.js';
export function createCalls(ctx: Context, timeoutMs: number) {
  let active = true;
  let gate: Promise<unknown> = Promise.resolve();
  const mounted = new Map<string, { key: string; providerKey: string; api: RemoteApi }>();
  async function invoke(item: CatalogItem, directory: CatalogItem[], params: unknown, signal: AbortSignal) {
    const mount = gate.catch(() => {}).then(async () => {
      if (!active || signal.aborted) throw Error('MCP request cancelled');
      const methods = [...new Set(directory.filter(entry => entry.serviceId === item.serviceId).map(entry => entry.entry.method))].sort();
      const key = JSON.stringify([item.provider, methods]);
      const previous = mounted.get(item.serviceId);
      if (previous?.key === key) return previous.api;
      if (previous) { mounted.delete(item.serviceId); await ctx.remote.$unmount(item.serviceId); }
      const api = await ctx.remote.$mount({ namespace: item.serviceId, methods, expectedProvider: item.provider });
      if (!active) { await ctx.remote.$unmount(item.serviceId); throw Error('MCP plugin stopped'); }
      mounted.set(item.serviceId, { key, providerKey: JSON.stringify(item.provider), api });
      return api;
    });
    gate = mount;
    const api = await mount;
    if (!active || signal.aborted) throw Error('MCP request cancelled');
    return api[item.entry.method](params, { signal, timeoutMs });
  }
  return { invoke, async reconcile(directory: CatalogItem[]) {
    const change = gate.catch(() => {}).then(async () => {
      for (const [namespace, entry] of mounted) {
        if (directory.some(item => item.serviceId === namespace && JSON.stringify(item.provider) === entry.providerKey)) continue;
        mounted.delete(namespace);
        await ctx.remote.$unmount(namespace);
      }
    });
    gate = change;
    await change;
  }, async close() {
    active = false;
    await gate.catch(() => {});
    await Promise.allSettled([...mounted.keys()].map(namespace => ctx.remote.$unmount(namespace)));
    mounted.clear();
  } };
}
