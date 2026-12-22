import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import NavigationEntry from './NavigationEntry.vue';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../navigation';
import { createPackageSlotCatalog } from '../content/packageSlotCatalog';
import { externalPageCatalogHost } from '../content/external-pages/platform';
import PackageSlotView from '../content/PackageSlotView.vue';
import View from './SettingsPage.vue';
import { createSettingsTabs, type SettingsTabsService } from './model';

const SETTINGS_PAGE = 'settings.page';
export const name = 'mono.ui-settings';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 11 }]);
  const navigation = ctx['mono.navigation'];
  ctx.effect(() => ctx['mono.pages'].register({
    key: SETTINGS_PAGE,
    navigation: { kind: 'state', state: { isSettingsOpen: true } },
    resolve: (_context, props) => ({ key: SETTINGS_PAGE, props }),
  }));
  ctx.provide('mono.ui-settings.page', { open: () => navigation.open(SETTINGS_PAGE) });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account-actions', target => target.register({
    kind: 'list', id: name, order: 0, component: NavigationEntry, bindings: { open: () => navigation.open(SETTINGS_PAGE) },
  })));
  const tabs = createSettingsTabs();
  ctx.provide('mono.ui-settings', tabs);
  ctx.effect(() => () => tabs.dispose());
  ctx.effect(() => createPackageSlotCatalog(ctx['mono.slots'], externalPageCatalogHost(ctx), withPluginContext(PackageSlotView, ctx),
    { name: 'settings.tab', tabs }));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.page', target => target.register({
    kind: 'single', component: View, bindings: { navigation: ctx['mono.navigation'], tabs },
    children: { 'settings.tab': { kind: 'keyed' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.ui-settings': SettingsTabsService } }

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.ui-settings.page': { open(): void } }
}
