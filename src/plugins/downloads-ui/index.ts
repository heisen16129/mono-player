import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import pluginStyle1 from './styles/responsive-layout.css?inline';
import TableMenu from './TableMenu.vue';
import { registerDownloadMenuActions } from './menuUI';
import { createDownloadMenu } from './menu';
import { listenForMenuDismiss } from '../base-context-menu/dismiss';
import { openPluginPage } from '../navigation/open';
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
import type { Plugin } from '@deepseek-ai/cordis';

export const name = 'mono.downloads-manager';
export const inject = ['mono.pages', 'mono.base-context-menu', 'mono.empty-state', 'mono.default-cover', 'mono.track-table', 'mono.slots', 'mono.remote-client', 'mono.storage-files'];
export function createDownloadsManagerPlugin(pageEnabled: boolean): Plugin<void> {
  return { name, inject, async apply(ctx: Context) {
    await registerDownloadService(ctx);
    if (pageEnabled) registerDownloadPage(ctx);
  } };
}

function registerDownloadPage(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 13 }, { css: pluginStyle1, order: 30 }]);
  ctx.effect(()=>ctx['mono.track-table'].slots.whenDeclared('track-table.context-menu',slot=>slot.register({kind:'chain',priority:10,component:withPluginContext(TableMenu,ctx),select:props=>(props.request as import('../track-table/types/contextMenu').TableMenuRequest)?.context==='downloads'?{}:null})));
  const menu = createDownloadMenu();
  const openPage = () => openPluginPage(ctx, { activeView: 'downloads' }, 'all');
  ctx.provide('mono.downloads.page', { ...menu, openPage });
  ctx.effect(() => () => menu.dispose());
  ctx.effect(() => listenForMenuDismiss(() => menu.close()));
  registerDownloadMenuActions(ctx);
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.downloads',
    matches: () => false,
    resolve: (_context, params) => ({ key: 'page.downloads', props: { ...params } }),
  }));

  const ViewWithDefaultCover = withEmptyState(withDefaultCover(View, ctx), ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.downloads', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx), children: { 'downloads.menu.actions': { kind: 'list' } },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation-actions', target => target.register({ kind: 'list', id: name, order: 40, component: withPluginContext(LibraryDownloadAction, ctx), bindings: { onOpenDownloads: openPage } })));
}
