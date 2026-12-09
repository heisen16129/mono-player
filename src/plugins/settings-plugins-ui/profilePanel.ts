import type { Context } from '@deepseek-ai/cordis';
import type {} from '../remote-client';
import { createPanelSnapshot } from '../ui-settings/panelSnapshot';
import { listBuiltinProfiles } from '../../plugin-host/boot/profileAccess';
import { hostClient } from '../../platform/host/index';

export function createProfilePanel(ctx: Context) {
  return createPanelSnapshot(ctx, 'plugins', {
    id: 'mono.settings-plugins-ui.profiles',
    load: () => listBuiltinProfiles(ctx),
    async subscribe(change, disconnected) {
      if (hostClient.listProfiles) return async () => {};
      const gateway = ctx['mono.remote-client'];
      const sub = await gateway.subscribe('mono.plugin-manager-host-service', 'profileChanged', () => change());
      void sub.done.catch(disconnected);
      try { await gateway.call('mono.plugin-manager-host-service', 'watchProfile', {}); }
      catch (error) { await sub.close(); throw error; }
      return () => sub.close();
    },
  });
}
