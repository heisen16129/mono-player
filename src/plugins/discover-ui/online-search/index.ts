import monoClientPackage from './package.json';
import { clientInject } from '../../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPrioritySettings } from './priority';
import type {} from '../../ui-slots';
import SearchHistoryLimitSetting from './SearchHistoryLimitSetting.vue';
import type { Context } from '@deepseek-ai/cordis';
import SearchInput from './components/SearchInput.vue';
import DiscoverSearchInput from './components/DiscoverSearchInput.vue';

export const inject = clientInject(monoClientPackage);
export const name = 'mono.online-search';
export async function apply(ctx: Context) {
  await registerPrioritySettings(ctx);
  ctx.provide(name, { component: SearchInput, discoverComponent: DiscoverSearchInput });
  ctx.inject(['mono.slots'], slotsCtx => {
    slotsCtx.effect(() => slotsCtx['mono.slots'].whenDeclared('settings.general.extensions', target => target.register({
      kind: 'list', id: name, order: 20, component: SearchHistoryLimitSetting,
    })));
  });
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.online-search': { component: typeof SearchInput; discoverComponent: typeof DiscoverSearchInput } }
}
