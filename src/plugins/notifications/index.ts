import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { listenForPlayerErrors } from './playerErrors';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../timer';
import Overlay from './Overlay.vue';
import { createNotificationsService } from './model';
import { createNotificationClock } from './platform';
import type { NotificationsService } from '../../../packages/plugin-contracts/src/notifications';

export const name = 'mono.notifications';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const notifications = createNotificationsService(createNotificationClock(ctx['mono.timer']));
  ctx.provide('mono.notifications', notifications);
  ctx.effect(() => listenForPlayerErrors(notifications));
  ctx.effect(() => () => notifications.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.notifications', target => target.register({
    kind: 'list', id: name, order: 30, component: Overlay, bindings: { notifications },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.notifications': NotificationsService }
}
