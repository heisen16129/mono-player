import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { createUIRenderer, type UIRenderer } from './renderer';

export const name = 'mono.ui-renderer';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  const renderer = createUIRenderer(ctx['mono.slots']);
  ctx.provide('mono.ui-renderer', renderer);
  ctx.effect(() => () => renderer.dispose());
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.ui-renderer': UIRenderer }
}
