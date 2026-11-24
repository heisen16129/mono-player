import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import SidebarMainNavLinks from './components/SidebarMainNavLinks.vue';

export const name = 'mono.navigation-menu';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.menu', target => target.register({ kind: 'single', component: SidebarMainNavLinks, children: { 'mono.navigation-menu': { kind: 'list' } } })));
}
