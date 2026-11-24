import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import SidebarBrand from './components/SidebarBrand.vue';

export const name = 'mono.navigation-brand';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.brand', target => target.register({ kind: 'single', component: SidebarBrand })));
}
