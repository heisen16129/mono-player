import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import Card from './Card.vue';
export const name = 'mono.playback-behavior';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.playback.behavior', slot => slot.register({ kind: 'single', component: Card })));
}
