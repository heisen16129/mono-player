import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { isDesktopCarrier } from '../../platform/environment';
import Panel from './components/UpdatePanel.vue';
import VersionInfo from './components/VersionInfo.vue';
export const name = 'mono.app-update';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account-info', slot => slot.register({ kind: 'single', component: VersionInfo })));
  if (!isDesktopCarrier()) return;
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.system.extensions', slot => slot.register({ kind: 'list', id: name, order: 30, component: Panel })));
}
