import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import WindowControls from './components/WindowControls.vue';
export const name = 'mono.window-controls';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.window-controls', target => target.register({ kind: 'single', component: WindowControls })));
}
