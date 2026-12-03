import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './PluginSettingsPanel.vue';

export const name = 'mono.settings-plugins-ui';
export const inject = ['mono.gateway', 'mono.ui-settings', 'mono.slots'];
export function apply(ctx: Context) {
  registerSettingsTab(ctx, { id: 'plugins', label: '插件', englishLabel: 'Plugins', order: 50 }, withPluginContext(Panel, ctx));
}
