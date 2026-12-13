import type { Context } from '@deepseek-ai/cordis';
import { defineAsyncComponent } from 'vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../ui-slots';
import { useFrontendLogSender } from './frontendCapture';
import type { GatewayHandle } from '../../../packages/plugin-contracts/src/gateway';

export const name = 'mono.runtime-log';
export const inject = ['mono.ui-settings', 'mono.slots', 'mono.remote-client'];
const Panel = defineAsyncComponent(() => import('./RuntimeLogPanel.vue'));

export function apply(ctx: Context) {
  const controller = new AbortController();
  let handle: GatewayHandle | undefined;
  const detach = useFrontendLogSender(async entries => {
    try {
      handle ??= await ctx['mono.remote-client'].resolve('mono.log-host-service', { signal: controller.signal });
      if (controller.signal.aborted) { await handle.close(); throw new Error('Log capture stopped'); }
      return await handle.call<{ enabled: boolean }>('appendBatch', { entries }, { signal: controller.signal });
    } catch (error) {
      const remote = handle;
      handle = undefined;
      if (remote) await remote.close().catch(() => {});
      throw error;
    }
  });
  ctx.effect(() => () => { detach(); controller.abort(); void handle?.close().catch(() => {}); });

  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.system.extensions', slot => slot.register({
    kind: 'list', id: name, order: 40, component: withPluginContext(Panel, ctx),
  })));
}
