import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/lyrics-popover.css?inline';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../playback';
import Action from './Action.vue';
export const name='mono.playback-speed';
export const inject=['mono.slots','mono.playback'];
export function apply(ctx:Context){
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 23 }]);ctx.effect(()=>ctx['mono.slots'].whenDeclared('player.actions',slot=>slot.register({kind:'list',id:name,order:50,component:Action,bindings:{playback:ctx['mono.playback']}})));}
