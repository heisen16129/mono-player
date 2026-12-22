import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { createMainWindowActions } from './actions';
import { registerWindowCloseListener } from './closeListener';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import WindowControls from './components/WindowControls.vue';
export const name = 'mono.window-controls-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const actions = createMainWindowActions(ctx);
  registerWindowCloseListener(ctx, actions);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.window-controls', target => target.register({ kind: 'single', component: WindowControls, bindings: { extensions: true, actions }, children: { 'window.controls.actions': { kind: 'list' } } })));
}
