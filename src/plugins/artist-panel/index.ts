import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import { withPluginContext } from '../remote-client/vue';
import { withEmptyState } from '../empty-state/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './ArtistListPanel.vue';

export const name = 'mono.artist-panel';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 7 }]);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('artists.navigation', target => target.register({
    kind: 'single',
    component: withPluginContext(withEmptyState(View, ctx), ctx),
    children: { 'artists.header-actions': { kind: 'list' } },
  })));
}
