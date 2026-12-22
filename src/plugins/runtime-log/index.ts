import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { defineAsyncComponent } from 'vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../ui-slots';
import { useFrontendLogSender } from './frontendCapture';

export const name = 'mono.runtime-log';
export const inject = clientInject(monoClientPackage);
const Panel = defineAsyncComponent(() => import('./RuntimeLogPanel.vue'));

export function apply(ctx: Context) {
  const controller = new AbortController();
  const detach = useFrontendLogSender(entries =>
    ctx['mono.remote-client'].call<{ enabled: boolean }>('mono.log-host-service', 'appendBatch', { entries }, { signal: controller.signal }),
  );
  ctx.effect(() => () => { detach(); controller.abort(); });

  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.system.extensions', slot => slot.register({
    kind: 'list', id: name, order: 40, component: withPluginContext(Panel, ctx),
  })));
}
