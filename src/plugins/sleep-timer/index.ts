import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withBaseDialog } from '../base-dialog/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../timer';
import type {} from '../ui-slots';
import type { SleepTimerService } from '../../../packages/plugin-contracts/src/sleep-timer';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/sleep-timer-remote.json';
import { createSleepTimerService } from './model';
import { createSleepTimerPlatform } from './platform';
import Action from './Action.vue';
import Overlay from './Overlay.vue';

export const name = 'mono.sleep-timer';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const DialogOverlay = withBaseDialog(Overlay, ctx);

  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['get', 'start', 'clear', 'pause', 'resume'], events: ['changed'] });
  const service = createSleepTimerService(createSleepTimerPlatform(remote), { now: Date.now, interval: (callback, delay) => ctx.interval(callback, delay) });
  ctx.provide('mono.sleep-timer', service);
  ctx.effect(() => () => service.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', target => target.register({ kind: 'list', id: name, order: 10, component: Action, bindings: { service } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', target => target.register({ kind: 'list', id: name + '.dialog', order: 20, component: DialogOverlay, bindings: { service } })));
  void service.initialize();
}
declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.sleep-timer': SleepTimerService } }
