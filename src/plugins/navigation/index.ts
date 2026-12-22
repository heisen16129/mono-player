import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import pluginStyle1 from './styles/responsive-layout.css?inline';
import pluginStyle2 from './styles/responsive.css?inline';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../library-home-ui';
import View from './AppMenuSurface.vue';
import { createNavigationService } from './model';
import { createPageOpener } from './open';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import type {} from '../ui-layout';

export const name = 'mono.navigation';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 5 }, { css: pluginStyle1, order: 27 }, { css: pluginStyle2, order: 35 }]);
  const navigation = createNavigationService(ctx['mono.library-home-ui.state'],
    () => ctx['mono.layout'].selectPanel(null), createPageOpener(ctx));
  ctx.provide('mono.navigation', navigation);
  ctx.effect(() => () => navigation.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.navigation', target => target.register({
    kind: 'single', component: withPluginContext(View, ctx),
    children: { 'navigation.brand': { kind: 'single' }, 'navigation.menu': { kind: 'single' }, 'navigation.favorites': { kind: 'single' }, 'navigation.playlist-create': { kind: 'single' }, 'navigation.playlists': { kind: 'single' }, 'navigation.account': { kind: 'single' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.navigation': NavigationService }
}
