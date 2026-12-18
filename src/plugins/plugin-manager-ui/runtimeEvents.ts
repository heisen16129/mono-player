import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type {} from './events';
import type { HostInstance } from '../../plugin-host/runtime-management/background';
import type { createRuntimeInstances } from '../../plugin-host/runtime-management/instances';
/** One bridge per subscribing plugin scope; no page-owned global listeners. */
export function bindRuntimeEvents(ctx: Context, instances?: ReturnType<typeof createRuntimeInstances>) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let close: (() => Promise<void>) | undefined;

  async function connect() {
    let disconnectInstances: (() => void) | undefined;
    try {
      const remote = await (ctx as RemoteContext).remote.$mount({
        namespace: 'mono.plugin-manager-host-service',
        methods: instances ? ['snapshot', 'listInstances'] : ['snapshot'],
        events: ['changed', 'catalogChanged', 'openPackageRequested'],
      }, { signal });
      close = () => remote.$close();
      if (signal.aborted) return;
      const subscription = await remote.$subscribe('changed', () => {
        if (!signal.aborted) {
          instances?.refresh();
          ctx.emit('mono/plugins/runtime-changed');
        }
      }, { signal });
      const catalog = await remote.$subscribe('catalogChanged', () => {
        if (!signal.aborted) ctx.emit('mono/plugins/catalog-changed');
      }, { signal });
      if (signal.aborted) return;
      const openPackage = await remote.$subscribe('openPackageRequested', data => {
        if (signal.aborted || !data || typeof data !== 'object') return;
        const input = data as Record<string, unknown>;
        if (typeof input.pluginId === 'string' && typeof input.revision === 'string' && typeof input.pageId === 'string') {
          ctx.emit('mono/plugins/open-package-requested', {
            pluginId: input.pluginId, revision: input.revision, pageId: input.pageId,
          });
        }
      }, { signal });
      if (signal.aborted) return;
      disconnectInstances = instances?.connect(() => remote.listInstances<HostInstance[]>({}, { signal }));
      ctx.emit('mono/plugins/runtime-changed');
      ctx.emit('mono/plugins/catalog-changed');
      await Promise.race([subscription.done, catalog.done, openPackage.done]);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'PLUGIN_DISABLED' && error.message === 'Instance is no longer current') {
        lifetime.abort();
      } else if (!signal.aborted) {
        console.warn('Plugin runtime event connection interrupted', error);
      }
    } finally {
      disconnectInstances?.();
      await close?.().catch(() => {});
      close = undefined;
      if (!signal.aborted) timer = setTimeout(() => { void connect(); }, 1000);
    }
  }

  ctx.effect(() => {
    void connect();
    return () => {
      lifetime.abort();
      clearTimeout(timer);
      return close?.();
    };
  });
}
