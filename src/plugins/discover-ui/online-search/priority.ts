import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../../remote-client/service';
import { withPluginContext } from '../../remote-client/vue';
import type {} from '../../ui-slots';
import PrioritySetting from './PrioritySetting.vue';
export async function registerPrioritySettings(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.settings', methods: ['read', 'update'] });
  ctx.effect(() => () => remote.$close());
  ctx.inject(['mono.slots'], child => {
    child.effect(() => child['mono.slots'].whenDeclared('settings.lyrics.priorities', slot => slot.register({
      kind: 'list', id: 'mono.online-search', order: 20, component: withPluginContext(PrioritySetting, ctx),
    })));
  });
}
