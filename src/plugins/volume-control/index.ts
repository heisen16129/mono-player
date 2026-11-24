import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../playback';
import Action from './Action.vue';
export const name='mono.volume-control';
export const inject=['mono.slots','mono.playback'];
export function apply(ctx:Context){ctx.effect(()=>ctx['mono.slots'].whenDeclared('player.controls.extra',slot=>slot.register({kind:'list',id:name,order:20,component:Action,bindings:{playback:ctx['mono.playback']}})));}
