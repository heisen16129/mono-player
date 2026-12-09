import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { withPluginContext } from '../remote-client/vue';
import MenuAction from './components/DownloadMenuAction.vue';
export function registerDownloadMenuActions(ctx: Context) {
  for (const [action, order] of [['retryDownload',10],['resumeDownload',20],['pauseDownload',30],['deleteDownload',60],['clearRecord',70]] as const) {
    ctx.effect(() => ctx['mono.slots'].whenDeclared('downloads.menu.actions', target => target.register({
      kind:'list', id:'mono.downloads-manager.'+action, order, component:withPluginContext(MenuAction,ctx), bindings:{action},
    })));
  }
}
