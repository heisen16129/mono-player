import { registerWindowCloseListener } from './closeListener';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import WindowControls from './components/WindowControls.vue';
export const name = 'mono.window-controls-ui';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  registerWindowCloseListener(ctx);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.window-controls', target => target.register({ kind: 'single', component: WindowControls, bindings: { extensions: true }, children: { 'window.controls.actions': { kind: 'list' } } })));
}
