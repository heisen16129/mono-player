import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../playback';
import Action from './Action.vue';
export const name='mono.playback-speed';
export const inject=['mono.slots','mono.playback'];
export function apply(ctx:Context){ctx.effect(()=>ctx['mono.slots'].whenDeclared('player.controls.extra',slot=>slot.register({kind:'list',id:name,order:10,component:Action,bindings:{playback:ctx['mono.playback']}})));}
