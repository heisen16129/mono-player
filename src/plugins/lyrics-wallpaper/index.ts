import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../navigation';
import { withPluginContext } from '../remote-client/vue';
import Panel from './WallpaperSettings.vue';

export const name = 'mono.lyrics-wallpaper';
export const inject = ['mono.gateway', 'mono.slots', 'mono.navigation'];

export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.general.extensions', slot => slot.register({
    kind: 'list', id: name, component: withPluginContext(Panel, ctx),
  })));
}
