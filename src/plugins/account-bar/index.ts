import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/responsive.css?inline';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './components/SidebarAccount.vue';

export const name = 'mono.account-bar';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 36 }]);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account', target => target.register({
    kind: 'single', component: View,
    children: {
      'navigation.account-actions': { kind: 'list' },
      'navigation.account-info': { kind: 'single' },
    },
  })));
}
