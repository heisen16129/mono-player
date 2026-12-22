import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { defineComponent, h, shallowRef } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import NavigationEntry from '../theme-ui/NavigationEntry.vue';
import View from './AppearanceView.vue';

const APPEARANCE_PAGE = 'page.ui-theme';
export const name = 'mono.appearance-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const navigation = ctx['mono.navigation'];
  const requestedTab = shallowRef<{ id: string }>();
  const AppearancePage = defineComponent(() => () => h(View, { requestedTab: requestedTab.value }));
  ctx.provide('mono.appearance-ui.page', { open: () => navigation.open(APPEARANCE_PAGE) });
  ctx.effect(() => ctx['mono.pages'].register({
    key: APPEARANCE_PAGE,
    activeView: 'themes',
    prepareNavigation(params) {
      if (typeof params.tab === 'string' && params.tab.trim()) requestedTab.value = { id: params.tab.trim() };
      else if (navigation.getSnapshot().activeView !== 'themes') requestedTab.value = undefined;
      return { kind: 'view', state: { activeView: 'themes' } };
    },
    resolve: (_context, params) => ({ key: APPEARANCE_PAGE, props: { ...params } }),
  }));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account-actions', target => target.register({
    kind: 'list', id: name, order: 10, component: NavigationEntry,
    bindings: { onOpenTheme: () => navigation.open(APPEARANCE_PAGE) },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: APPEARANCE_PAGE, component: AppearancePage,
    children: { 'appearance.tabs': { kind: 'list' }, 'appearance.tab': { kind: 'keyed' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.appearance-ui.page': { open(): void } }
}
