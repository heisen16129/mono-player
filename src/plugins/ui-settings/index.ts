import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../navigation';
import { createPackageSlotCatalog } from '../content/packageSlotCatalog';
import { externalPageCatalogHost } from '../content/external-pages/platform';
import PackageSlotView from '../content/PackageSlotView.vue';
import View from './SettingsPage.vue';
import { createSettingsTabs, type SettingsTabsService } from './model';

export const name = 'mono.ui-settings';
export const inject = ['mono.gateway', 'mono.slots', 'mono.navigation'];
export function apply(ctx: Context) {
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
