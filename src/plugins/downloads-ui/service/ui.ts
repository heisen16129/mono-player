import LyricsDownloadActions from './components/LyricsDownloadActions.vue';
import LyricFormatDownloadButton from './components/LyricFormatDownloadButton.vue';
import LyricMenuCoverDownload from './components/LyricMenuCoverDownload.vue';
import { withPluginContext } from '../../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../track-table';
import type {} from '../../ui-slots';
import DockDownloadButton from './components/DockDownloadButton.vue';
import DownloadAction from './components/TrackDownloadActionButton.vue';
import DownloadHeader from './components/DownloadColumnHeader.vue';
import DownloadMenuAction from './components/DownloadMenuAction.vue';
import DownloadDirectorySetting from './components/DownloadDirectorySetting.vue';
import { withFileStorage } from '../../storage-files/vue';
import type {} from '../../storage-files';

export function registerDownloadUI(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.storage.extensions', slot => slot.register({
    kind: 'list', id: 'mono.downloads-manager.directory', order: 10,
    component: withFileStorage(DownloadDirectorySetting, ctx['mono.storage-files']),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('lyrics.format.footer', slot => slot.register({
    kind: 'list', id: 'mono.downloads-manager.cover', order: 10, component: withPluginContext(LyricMenuCoverDownload, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('lyrics.format.actions', slot => slot.register({
    kind: 'list', id: 'mono.downloads-manager.lyric-format', order: 10, component: withPluginContext(LyricFormatDownloadButton, ctx),
  })));
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('lyrics.menu.actions',slot=>slot.register({kind:'list',id:'mono.downloads-manager.lyrics',order:40,component:withPluginContext(LyricsDownloadActions,ctx)})));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', target => target.register({
    kind: 'list', id: 'mono.downloads-manager', order: 20, component: withPluginContext(DockDownloadButton, ctx),
  })));
  const tableSlots = ctx['mono.track-table'].slots;
  ctx.effect(() => tableSlots.whenDeclared('track-table.row.actions', target => target.register({
    kind: 'list', id: 'mono.downloads-manager', order: 20, component: withPluginContext(DownloadAction, ctx),
  })));
  ctx.effect(() => tableSlots.whenDeclared('track-table.header.actions', target => target.register({
    kind: 'list', id: 'mono.downloads-manager', order: 20, component: DownloadHeader,
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: 'mono.downloads-manager', order: 40, component: withPluginContext(DownloadMenuAction, ctx),
  })));
}
