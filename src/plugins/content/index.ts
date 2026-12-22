import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withPluginContext } from '../remote-client/vue';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pageLayoutStyle from './styles/page-layout.css?inline';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import PackageSlotView from './PackageSlotView.vue';
import { createPackageSlotCatalog } from './packageSlotCatalog';
import View from './AppMainContent.vue';
import type {} from '../navigation';
import type { Component } from 'vue';
import { createExternalPageCatalog } from './external-pages/catalog';
import { bindStartupHomepage } from '../../plugin-host/ui/homepageStartup';
import { bindHomepageControl } from '../../plugin-host/ui/homepageControl';
import { registerHomepageShortcuts } from './homepageShortcuts';
import { externalPageCatalogHost } from './external-pages/platform';
import ExternalRootPage from './external-pages/RootPage.vue';
import RuntimeSlotAction from './external-pages/RuntimeSlotAction.vue';
import RuntimeActionGroup from './external-pages/RuntimeActionGroup.vue';
import { bindRuntimeActions } from './external-pages/runtimeActions';

export const name = 'mono.content';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pageLayoutStyle, order: 10 }]);
  const host = externalPageCatalogHost(ctx);
  const pages = ctx['mono.pages'];
  ctx.effect(() => bindRuntimeActions(ctx['mono.slots'], ctx['mono.remote-client'], host, { button: RuntimeSlotAction, menu: RuntimeActionGroup }));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.content', target => target.register({
    kind: 'single', component: withPluginContext(View, ctx),
    children: { 'main.page': { kind: 'keyed' } },
  })));
  ctx.effect(() => createPackageSlotCatalog(ctx['mono.slots'], host, withPluginContext(PackageSlotView, ctx)));
  const catalog = createExternalPageCatalog(host, withPluginContext(ExternalRootPage, ctx),
    id => (ctx.get(id + '.page') as { homeComponent?: Component } | undefined)?.homeComponent, pages);
  ctx.effect(() => bindHomepageControl(ctx['mono.remote-client']));
  ctx.provide('mono.content.homepage', true);
  registerHomepageShortcuts(ctx);
  ctx.effect(() => {
    const unbindStartup = bindStartupHomepage(ctx, packages => { void catalog.refresh(packages); });
    const unwatch = ctx.on('internal/service', service => {
      if (service.endsWith('.page') && !service.startsWith('mono.')) void catalog.refresh();
    }, { global: true });
    return () => { unbindStartup(); unwatch(); catalog.dispose(); };
  });
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.content.homepage': true;
  }
}
