import type { Context } from '@deepseek-ai/cordis';
import BaseDialog from './components/BaseDialog.vue';
export const name = 'mono.base.dialog';
export function apply(ctx: Context) { ctx.provide(name, { component: BaseDialog }); }
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.base.dialog': { component: typeof BaseDialog } }
}
