import type { Context } from '@deepseek-ai/cordis';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import { createSlotRegistry } from './registry';

export const name = 'mono.ui-slots';
export function apply(ctx: Context) {
  const slots = createSlotRegistry();
  ctx.provide('mono.slots', slots);
  ctx.effect(() => () => slots.dispose());
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.slots': SlotRegistry }
}
