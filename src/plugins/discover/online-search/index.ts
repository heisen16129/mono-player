import type { Context } from '@deepseek-ai/cordis';
import SearchInput from './components/SearchInput.vue';
import DiscoverSearchInput from './components/DiscoverSearchInput.vue';

export const name = 'mono.online-search';
export function apply(ctx: Context) {
  ctx.provide(name, { component: SearchInput, discoverComponent: DiscoverSearchInput });
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.online-search': { component: typeof SearchInput; discoverComponent: typeof DiscoverSearchInput } }
}
