import { registerPluginStyles } from '../../plugin-host/ui/styles';
import themeTokens from '../theme-ui/styles/theme-tokens.css?inline';
import pinkTheme from '../theme-ui/pink.css?inline';
import pluginStyle0 from './styles/tray-menu.css?inline';
import { createTrayPlaybackPlugin } from '../playback/tray';
import { mountTrayPlayback } from '../playback/trayRemote';
import { createSlotRegistry } from '../ui-slots/registry';
import { createSlotRoot } from '../ui-slots/renderer';
import type { Component } from 'vue';
import View from './TrayMenuView.vue';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import * as connection from '../connection';
import * as gateway from '../gateway-desktop/service';
import * as remoteClient from '../remote-client/service';
import type {} from '../../../packages/plugin-contracts/src/ui-theme-service-remote';
import type { RemoteContext } from '../remote-client/service';
import type { TrayMenuService, TrayState } from '../../../packages/plugin-contracts/src/tray';

export const name = 'mono.tray-menu';
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [
    { css: themeTokens, order: 0 },
    { css: pinkTheme, order: 1 },
    { css: pluginStyle0, order: 26 },
  ]);
  await ctx.plugin(connection);
  await ctx.plugin(gateway);
  await ctx.plugin(remoteClient);
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.ui-theme-service', methods: ['listThemes'] });
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.desktop-access', methods: ['trayState', 'trayAction'] });
  const playback = await mountTrayPlayback(ctx);
  const service: TrayMenuService = {
    state: () => remote.trayState<TrayState>({}),
    subscribeTrack: playback.subscribeTrack,
    subscribePlaybackStatus: playback.subscribePlaybackStatus,
    action: async (action, pluginId) => { await remote.trayAction({ action, ...(pluginId ? { pluginId } : {}) }); },
  };
  ctx.provide('mono.tray-menu', service);
  const slots = createSlotRegistry();
  slots.register('root', { kind: 'single', component: withPluginContext(View, ctx),
    children: { 'tray.menu.sections': { kind: 'list' } },
  });
  ctx.effect(() => () => slots.dispose());
  await ctx.plugin(createTrayPlaybackPlugin(slots, service, playback));
  ctx.provide('mono.tray-menu.page', { component: createSlotRoot(slots) });
}
declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.tray-menu': TrayMenuService; 'mono.tray-menu.page': {component:Component} } }
