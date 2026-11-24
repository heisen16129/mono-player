import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './AppMenuSurface.vue';
import { createNavigationService } from './model';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import type {} from '../ui-layout';

export const name = 'mono.navigation';
export const inject = ['mono.slots', 'mono.layout'];
export function apply(ctx: Context) {
  const navigation = createNavigationService(() => ctx['mono.layout'].selectPanel(null));
  ctx.provide('mono.navigation', navigation);
  ctx.effect(() => () => navigation.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.navigation', target => target.register({
    kind: 'single', component: View,
    children: { 'navigation.brand': { kind: 'single' }, 'navigation.menu': { kind: 'single' }, 'navigation.favorites': { kind: 'single' }, 'navigation.playlist-create': { kind: 'single' }, 'navigation.playlists': { kind: 'single' }, 'navigation.account': { kind: 'single' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.navigation': NavigationService }
}
