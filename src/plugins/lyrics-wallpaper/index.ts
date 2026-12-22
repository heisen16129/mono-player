import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { createWallpaperState, type WallpaperState } from './state';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../navigation';
import { withPluginContext } from '../remote-client/vue';
import { createPanelSnapshot } from '../ui-settings/panelSnapshot';
import type { WallpaperStatus } from './WallpaperSettings.vue';
import Panel from './WallpaperSettings.vue';

export const name = 'mono.lyrics-wallpaper';
export const inject = clientInject(monoClientPackage);

export async function apply(ctx: Context) {
  const state = createWallpaperState(ctx['mono.remote-client']);
  ctx.effect(() => () => state.dispose());
  await state.initialize();
  ctx.provide('mono.lyrics-wallpaper.state', state.service);
  const snapshot = createPanelSnapshot<WallpaperStatus>(ctx, 'general', {
    id: name,
    load: () => ctx['mono.remote-client'].call('mono.wallpaper-host-service', 'wallpaper', {}),
    async subscribe(change) {
      const stop = state.service.subscribe(() => change());
      return async () => { stop(); };
    },
  });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.general.extensions', slot => slot.register({
    kind: 'list', id: name, component: withPluginContext(Panel, ctx), bindings: { snapshot },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.lyrics-wallpaper.state': WallpaperState } }
