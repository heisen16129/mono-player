import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { shortcutActions } from './actions';
import { listenForShortcuts } from './runtime';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../playback-queue';
import Card from './SettingsCard.vue';
export const name='mono.shortcuts';
export const inject=['mono.slots'];
export function apply(ctx:Context) {
  const player=usePlayerStore();
  ctx.effect(()=>listenForShortcuts({bindings:computed(()=>readSetting('appShortcuts')),enabled:computed(()=>readSetting('enableAppShortcuts')),actions:shortcutActions(player,()=>ctx.get('mono.playback-queue'))}));
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('settings.system.extensions',slot=>slot.register({kind:'list',id:name,order:10,component:Card})));
}
