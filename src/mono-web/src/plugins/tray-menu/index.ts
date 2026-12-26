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
import * as remoteClient from '../remote-client/service';
import type {} from '../../../contracts/src/ui-theme-service-remote';
import type { RemoteContext } from '../remote-client/service';
import { artistLabel } from '../../utils/artist';
import type { TrayMenuService, TrayState } from '../../../../mono-desktop/client/contracts/tray';

export const name = 'mono.tray-menu';
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [
    { css: themeTokens, order: 0 },
    { css: pinkTheme, order: 1 },
    { css: pluginStyle0, order: 26 },
  ]);
  await ctx.plugin(connection);
  await ctx.plugin(remoteClient);
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.ui-theme-host-service', methods: ['listThemes'] });
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.tray-desktop-service', methods: ['action'] });
  const contributions = await (ctx as RemoteContext).remote.$mount({namespace:'mono.plugin-actions-host-service',methods:['listDeclaredActions','invokeDeclaredAction']});
  const playback = await mountTrayPlayback(ctx);
  const slot = 'tray.menu.items';
  const service: TrayMenuService = {
    async state() {
      const [snapshot, menuItems] = await Promise.all([playback.snapshot(), contributions.listDeclaredActions<TrayState['menuItems']>({slot})]);
      const track = snapshot.current?.track;
      return {title:track?.title || 'Mono Player', artist:artistLabel(track?.artist,''), artwork:track?.artwork ?? null,
        isPlaying:snapshot.audio.isPlaying, playbackMode:snapshot.playbackMode, menuItems};
    },
    subscribeTrack: playback.subscribeTrack,
    subscribePlaybackStatus: playback.subscribePlaybackStatus,
    async action(action, pluginId, itemCount) {
      if (pluginId) {
        const after = await contributions.invokeDeclaredAction<'show'|'dismiss'|null>({slot,pluginId,actionId:action});
        if (after) await remote.action({action:after});
      } else await remote.action({action,...(itemCount!==undefined?{itemCount}:{})});
    },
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
