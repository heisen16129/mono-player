import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './SystemSettingsPanel.vue';

export const name = 'mono.settings-system-ui';
export const inject = ['mono.ui-settings', 'mono.slots'];
export async function apply(ctx: Context) {
  registerSettingsTab(ctx, { id: 'system', label: '系统', englishLabel: 'System', order: 60 }, Panel);
}
