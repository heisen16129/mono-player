import type { Context } from '@deepseek-ai/cordis';
import type {} from '../navigation';
import type { GatewayService, GatewaySubscription } from '../../../packages/plugin-contracts/src/gateway';

export function registerSettingsTrayAction(ctx: Context) {
  ctx.effect(() => {
    let active = true, subscription: GatewaySubscription | undefined;
    const gateway = ctx.get('mono.gateway') as GatewayService;
    void gateway.subscribe('mono.desktop-access', 'trayActionRequested', action => {
      if (active && action === 'settings') ctx['mono.navigation'].openSettingsView();
    }).then(async value => {
      subscription = value;
      if (!active) { await value.close(); return; }
      await value.done;
    }).catch(error => { if (active) console.warn('Settings tray action unavailable', error); });
    return () => { active = false; void subscription?.close().catch(() => {}); };
  });
}
