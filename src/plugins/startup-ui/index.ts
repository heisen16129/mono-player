import type { Context } from '@deepseek-ai/cordis';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type {} from '../../plugin-host/startup/views';
import monoClientPackage from './package.json';
import StartupView from './StartupView.vue';

export const name = 'mono.startup-ui';
export const inject = clientInject(monoClientPackage);

export function apply(ctx: Context) {
  ctx.inject(['mono.startup.views'], scope => {
    scope.effect(() => scope['mono.startup.views'].register({ id: name, component: StartupView }));
  });
}
