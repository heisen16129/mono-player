import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/lyrics-popover.css?inline';
import { registerOutputFallback } from './fallback';
import { registerOutputSettings } from './outputSettings';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../playback';
import Action from './Action.vue';
export const name='mono.volume-control';
export const inject=['mono.slots','mono.playback','mono.remote-client'];
export async function apply(ctx:Context){
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 24 }]);await registerOutputSettings(ctx);registerOutputFallback(ctx);ctx.effect(()=>ctx['mono.slots'].whenDeclared('player.secondary-actions',slot=>slot.register({kind:'list',id:name,order:60,component:Action,bindings:{playback:ctx['mono.playback']}})));}
