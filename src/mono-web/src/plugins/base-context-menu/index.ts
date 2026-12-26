import type { Context } from '@deepseek-ai/cordis';
import BaseContextMenu from './components/BaseContextMenu.vue';
export const name = 'mono.base-context-menu';
export function apply(ctx: Context) { ctx.provide(name, { component: BaseContextMenu }); }
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.base-context-menu': { component: typeof BaseContextMenu } }
}
