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
  await ctx.plugin(connection);
  await ctx.plugin(gateway);
  await ctx.plugin(remoteClient);
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.ui-theme-service', methods: ['listThemes'] });
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.desktop-access', methods: ['trayState', 'trayAction'], events: ['trayChanged'] });
  const service: TrayMenuService = {
    state: () => remote.trayState<TrayState>({}),
    action: async (action, pluginId) => { await remote.trayAction({ action, ...(pluginId ? { pluginId } : {}) }); },
    subscribe: async listener => {
      const subscription = await remote.$subscribe('trayChanged', listener);
      void subscription.done.catch(() => console.warn('Tray state subscription stopped'));
      return () => subscription.close();
    },
  };
  ctx.provide('mono.tray-menu', service);
  ctx.provide('mono.tray-menu.page', { component: withPluginContext(View, ctx) });
}
declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.tray-menu': TrayMenuService; 'mono.tray-menu.page': {component:Component} } }
