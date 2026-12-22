import type { Context } from '@deepseek-ai/cordis';
import ColorPicker from './ColorPicker.vue';

export const name = 'mono.color-picker';
export function apply(ctx: Context) { ctx.provide(name, { component: ColorPicker }); }

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.color-picker': { component: typeof ColorPicker } }
}
