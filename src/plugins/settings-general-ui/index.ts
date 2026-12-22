import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './GeneralSettingsPanel.vue';

export const name = 'mono.settings-general-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerSettingsTab(ctx, { id: 'general', label: '常用', englishLabel: 'General', order: 10 }, Panel);
}
