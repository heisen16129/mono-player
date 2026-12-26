import type { Context } from '@deepseek-ai/cordis';
import SpinnerIcon from './components/SpinnerIcon.vue';
export const name = 'mono.spinner-icon';
export function apply(ctx: Context) { ctx.provide(name, { component: SpinnerIcon }); }
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.spinner-icon': { component: typeof SpinnerIcon } }
}
