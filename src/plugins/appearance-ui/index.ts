import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { openPluginPage } from '../navigation/open';
import NavigationEntry from '../theme-ui/NavigationEntry.vue';
import View from './AppearanceView.vue';

export const name = 'mono.appearance-ui';
export const inject = ['mono.pages', 'mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.ui-theme',
    matches: ({ state }) => state.activeView === 'themes',
    resolve: (_context, params) => ({ key: 'page.ui-theme', props: { ...params } }),
  }));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account-actions', target => target.register({
    kind: 'list', id: name, order: 10, component: NavigationEntry,
    bindings: { onOpenTheme: () => openPluginPage(ctx, { activeView: 'themes' }) },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.ui-theme', component: View,
    children: { 'appearance.tabs': { kind: 'list' }, 'appearance.tab': { kind: 'keyed' } },
  })));
}
