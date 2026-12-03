import { createWallpaperState, type WallpaperState } from './state';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../navigation';
import { withPluginContext } from '../remote-client/vue';
import Panel from './WallpaperSettings.vue';

export const name = 'mono.lyrics-wallpaper';
export const inject = ['mono.gateway', 'mono.slots', 'mono.navigation'];

export async function apply(ctx: Context) {
  const state = createWallpaperState(ctx['mono.gateway']);
  ctx.effect(() => () => state.dispose());
  await state.initialize();
  ctx.provide('mono.lyrics-wallpaper.state', state.service);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.general.extensions', slot => slot.register({
    kind: 'list', id: name, component: withPluginContext(Panel, ctx),
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.lyrics-wallpaper.state': WallpaperState } }
