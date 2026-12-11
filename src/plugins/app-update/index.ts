import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { isDesktopCarrier } from '../../platform/environment';
import Panel from './components/UpdatePanel.vue';
export const name = 'mono.app-update';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  if (!isDesktopCarrier()) return;
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.system.extensions', slot => slot.register({ kind: 'list', id: name, order: 30, component: Panel })));
}
