import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './components/SidebarAccount.vue';

export const name = 'mono.account-bar';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account', target => target.register({
    kind: 'single', component: View,
    children: { 'navigation.account-actions': { kind: 'list' } },
  })));
}
