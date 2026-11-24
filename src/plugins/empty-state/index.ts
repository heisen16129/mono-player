import type { Context } from '@deepseek-ai/cordis';
import EmptyState from './components/EmptyState.vue';
export const name = 'mono.empty-state';
export function apply(ctx: Context) { ctx.provide(name, { component: EmptyState }); }
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.empty-state': { component: typeof EmptyState } }
}
