import { withPluginContext } from '../remote-client/vue';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pageLayoutStyle from './styles/page-layout.css?inline';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import PackageSlotView from './PackageSlotView.vue';
import { createPackageSlotCatalog } from './packageSlotCatalog';
import View from './AppMainContent.vue';
import type {} from '../navigation';
import { defineComponent, h } from 'vue';
import ExternalTrackLayout from './external-pages/TrackLayout.vue';
import PluginPackagePage from '../../components/plugins/PluginPackagePage.vue';
import { canAccessTrackPage } from '../../plugin-host/pages/trackPage';
import { createExternalPageCatalog } from './external-pages/catalog';
import { externalPageCatalogHost } from './external-pages/platform';
import ExternalPage from './external-pages/Page.vue';
import ExternalRootPage from './external-pages/RootPage.vue';
import ShellAction from './external-pages/ShellAction.vue';
import PackageNavigationEntry from './external-pages/PackageNavigationEntry.vue';
import PackagePageAction from './external-pages/PackagePageAction.vue';
import { withBaseDialog } from '../base-dialog/vue';

export const name = 'mono.content';
export const inject = ['mono.pages', 'mono.remote-client', 'mono.slots', 'mono.navigation', 'mono.layout.panel', 'mono.layout', 'mono.base.dialog'];
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pageLayoutStyle, order: 10 }]);
  const host = externalPageCatalogHost(ctx);
  const TrackLayout = withPluginContext(ExternalTrackLayout, ctx);
  const PackagePage = withPluginContext(PluginPackagePage, ctx);
  const pages = ctx['mono.pages'];
  const registerPage = (key: string) => pages.register({ key, resolve: (_context, props) => ({ key, props }) });
  const installReplacement = (target: string, item: import('../../plugin-host/package-management/packages').HostPackage) => {
    const component = defineComponent({ inheritAttrs: false, setup(_, { attrs }) {
      const identity = { pluginId: item.manifest.id, expectedRevision: item.revision };
      return () => Array.isArray(attrs.tracks) && canAccessTrackPage(item.grants)
        ? h(TrackLayout, { ...attrs, ...identity })
        : h(PackagePage, { ...identity, onFailed: attrs.onFailed });
    } });
    return pages.registerReplacement({ target, id: item.manifest.id, component });
  };
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.content', target => target.register({
    kind: 'single', component: withPluginContext(View, ctx),
    children: { 'main.page': { kind: 'keyed' } },
  })));
  ctx.effect(() => createPackageSlotCatalog(ctx['mono.slots'], host, withPluginContext(PackageSlotView, ctx), undefined,
    { layout: ctx['mono.layout'], menuEntry: withPluginContext(PackageNavigationEntry, ctx), pageDialog: withBaseDialog(withPluginContext(PackagePageAction, ctx), ctx) }, {
      owner: pages.replacementOwner, subscribe: pages.subscribe, register: installReplacement, registerPage,
    }));
  ctx.effect(() => {
    const catalog = createExternalPageCatalog(ctx['mono.slots'], ctx['mono.layout'], host,
      { page: withPluginContext(ExternalPage, ctx), root: withPluginContext(ExternalRootPage, ctx), shellAction: ShellAction }, registerPage, pages);
    return () => catalog.dispose();
  });
}
