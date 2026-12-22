import monoClientPackage from './package.json';
import { registerPageShortcut } from '../../plugin-host/ui/pageShortcut';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import pluginStyle1 from './styles/responsive-layout.css?inline';
import TableMenu from './TableMenu.vue';
import { registerDownloadMenuActions } from './menuUI';
import { createDownloadMenu } from './menu';
import { listenForMenuDismiss } from '../base-context-menu/dismiss';
import type {} from '../navigation';
import type {} from '../base-context-menu';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../track-table';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './AppDownloadsPageOutlet.vue';
import LibraryDownloadAction from './LibraryDownloadAction.vue';
import { registerDownloadService } from './service/remote';

const DOWNLOADS_PAGE = 'page.downloads';
export const name = 'mono.downloads-manager';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  await registerDownloadService(ctx);
  registerDownloadPage(ctx);
}

function registerDownloadPage(ctx: Context) {
  const navigation = ctx['mono.navigation'];
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 13 }, { css: pluginStyle1, order: 30 }]);
  ctx.effect(()=>ctx['mono.track-table'].slots.whenDeclared('track-table.context-menu',slot=>slot.register({kind:'chain',priority:10,component:withPluginContext(TableMenu,ctx),select:props=>(props.request as import('../track-table/types/contextMenu').TableMenuRequest)?.context==='downloads'?{}:null})));
  const menu = createDownloadMenu();
  const openPage = () => navigation.open(DOWNLOADS_PAGE);
  ctx.provide('mono.downloads.page', { ...menu, openPage: openPage });
  registerPageShortcut(ctx, monoClientPackage.mono.plugin, 'mono.downloads.page', 'openPage', 'Open Downloads', openPage, 'download');
  ctx.effect(() => () => menu.dispose());
  ctx.effect(() => listenForMenuDismiss(() => menu.close()));
  registerDownloadMenuActions(ctx);
  ctx.effect(() => ctx['mono.pages'].register({
    key: DOWNLOADS_PAGE,
    activeView: 'downloads',
    matches: () => false,
    resolve: (_context, params) => ({ key: DOWNLOADS_PAGE, props: { ...params } }),
  }));

  const ViewWithDefaultCover = withEmptyState(withDefaultCover(View, ctx), ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: DOWNLOADS_PAGE, component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx), children: { 'downloads.menu.actions': { kind: 'list' } },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation-actions', target => target.register({ kind: 'list', id: name, order: 40, component: withPluginContext(LibraryDownloadAction, ctx), bindings: { onOpenDownloads: openPage } })));
}
