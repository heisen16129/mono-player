import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../track-context-menu';
import { withPluginContext } from '../remote-client/vue';
import OpenFolderMenuAction from './components/OpenFolderMenuAction.vue';

export function registerFileOperationsUI(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('downloads.menu.actions', target => target.register({kind:'list',id:'mono.file-operations-service',order:80,component:withPluginContext(OpenFolderMenuAction,ctx)})));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: 'mono.file-operations-service', order: 100,
    component: withPluginContext(OpenFolderMenuAction, ctx),
  })));
}
