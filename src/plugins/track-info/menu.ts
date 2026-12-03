import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from './index';
import { withPluginContext } from '../remote-client/vue';
import MenuAction from './MenuAction.vue';
export function registerDurationMenu(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: 'mono.track-info.duration', order: 110, component: withPluginContext(MenuAction, ctx), bindings: { info: ctx['mono.track-info'] },
  })));
}
