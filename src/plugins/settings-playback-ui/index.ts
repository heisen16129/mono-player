import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './PlaybackSettingsPanel.vue';
import type {} from '../storage-files';

export const name = 'mono.settings-playback-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerSettingsTab(ctx, { id: 'playback', label: '播放', englishLabel: 'Playback', order: 30 }, Panel, ctx['mono.storage-files']);
}
