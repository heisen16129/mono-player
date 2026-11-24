import type { Context } from '@deepseek-ai/cordis';
import SearchInput from './components/SearchInput.vue';
export const name = 'mono.search-input';
export function apply(ctx: Context) { ctx.provide(name, { component: SearchInput }); }
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.search-input': { component: typeof SearchInput } }
}
