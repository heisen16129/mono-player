import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import SidebarMainNavLinks from './components/SidebarMainNavLinks.vue';

export const name = 'mono.navigation-menu';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 19 }]);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.menu', target => target.register({ kind: 'single', component: SidebarMainNavLinks, children: { 'mono.navigation-menu': { kind: 'list' } } })));
}
