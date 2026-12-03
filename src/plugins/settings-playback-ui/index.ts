import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './PlaybackSettingsPanel.vue';
import type {} from '../storage-files';

export const name = 'mono.settings-playback-ui';
export const inject = ['mono.ui-settings', 'mono.slots', 'mono.storage-files'];
export function apply(ctx: Context) {
  registerSettingsTab(ctx, { id: 'playback', label: '播放', englishLabel: 'Playback', order: 30 }, Panel, ctx['mono.storage-files'], { 'settings.playback.behavior': { kind: 'single' }, 'settings.playback.effects': { kind: 'single' } });
}
