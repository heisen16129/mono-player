import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import SidebarFavoritesNavLink from './components/SidebarFavoritesNavLink.vue';

export const name = 'mono.favorites-nav';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.favorites', target => target.register({ kind: 'single', component: SidebarFavoritesNavLink })));
}
