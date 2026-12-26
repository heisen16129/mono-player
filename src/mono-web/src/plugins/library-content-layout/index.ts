import type { Context } from '@deepseek-ai/cordis';
import LibraryContentLayout from './components/LibraryContentLayout.vue';

export const name = 'mono.library-content-layout';
export function apply(ctx: Context) {
  ctx.provide(name, { component: LibraryContentLayout });
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.library-content-layout': { component: typeof LibraryContentLayout } }
}
