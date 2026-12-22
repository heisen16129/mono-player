import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './PluginSettingsPanel.vue';
import { defineComponent, h } from 'vue';
import { createPanelSnapshot } from '../ui-settings/panelSnapshot';
import { listRuntimeEntries } from '../../plugin-host/runtime-management/entries';
import { createProfilePanel } from './profilePanel';

export const name = 'mono.settings-plugins-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const entries = createPanelSnapshot(ctx, 'plugins', {
    id: 'mono.settings-plugins-ui.entries',
    load: () => listRuntimeEntries(ctx),
    async subscribe(change) {
      const stop = ctx.on('mono/plugins/runtime-changed', () => change());
      return async () => { stop(); };
    },
  });
  const profiles = createProfilePanel(ctx);
  const component = defineComponent({ setup: () => () => h(Panel, { entries, profiles }) });
  registerSettingsTab(ctx, { id: 'plugins', label: '插件', englishLabel: 'Plugins', order: 50 }, withPluginContext(component, ctx));
}
