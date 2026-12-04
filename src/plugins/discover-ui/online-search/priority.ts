import type { Context } from '@deepseek-ai/cordis';
import { withPluginContext } from '../../remote-client/vue';
import type {} from '../../ui-slots';
import PrioritySetting from './PrioritySetting.vue';
export function registerPrioritySettings(ctx: Context) {
  ctx.inject(['mono.slots'], child => {
    child.effect(() => child['mono.slots'].whenDeclared('settings.lyrics.priorities', slot => slot.register({
      kind: 'list', id: 'mono.online-search', order: 20, component: withPluginContext(PrioritySetting, ctx),
    })));
  });
}
