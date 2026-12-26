import type { Context } from '@deepseek-ai/cordis';
import DefaultCover from './components/DefaultCover.vue';
export const name = 'mono.default-cover';
export function apply(ctx: Context) { ctx.provide(name, { component: DefaultCover }); }
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.default-cover': { component: typeof DefaultCover } }
}
