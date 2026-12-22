import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './SystemSettingsPanel.vue';

export const name = 'mono.settings-system-ui';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  registerSettingsTab(ctx, { id: 'system', label: '系统', englishLabel: 'System', order: 60 }, Panel);
}
