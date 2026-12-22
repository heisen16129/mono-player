import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../source-search-ui';
import View from './Dialog.vue';
export const name = 'mono.cover-search';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const component = withPluginContext(View, ctx);
  for (const name of ['cover.search', 'settings.lyrics.cover-search']) {
    ctx.effect(() => ctx['mono.slots'].whenDeclared(name, slot => slot.register({
      kind: 'single', component, bindings: { searchUI: ctx['mono.source-search.dialog'] },
    })));
  }
}
