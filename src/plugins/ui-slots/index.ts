import { createUIRenderer, type UIRenderer } from './renderer';
import { createPageRegistry } from './pages';
import type { Context } from '@deepseek-ai/cordis';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import { createSlotRegistry } from './registry';
import { appHostSlots } from './appHostSlots';

export const name = 'mono.ui-slots';
export function apply(ctx: Context) {
  const slots = createSlotRegistry(appHostSlots);
  const pages = createPageRegistry();
  ctx.provide('mono.pages', pages);
  ctx.effect(() => () => pages.dispose());
  ctx.provide('mono.slots', slots);
  const renderer = createUIRenderer(slots, pages);
  ctx.provide('mono.slots.renderer', renderer);
  ctx.effect(() => () => renderer.dispose());
  ctx.effect(() => () => slots.dispose());
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.slots.renderer': UIRenderer; 'mono.slots': SlotRegistry; 'mono.pages': import('./pages').PageRegistry }
}
