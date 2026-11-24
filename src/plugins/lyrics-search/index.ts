import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../source-search-ui';
import View from './Overlay.vue';
export const name = 'mono.lyrics-search';
export const inject = ['mono.slots', 'mono.sources', 'mono.source-search-ui'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('lyrics.search', slot => slot.register({
    kind: 'single', component: View, bindings: { searchUI: ctx['mono.source-search-ui'] },
  })));
}
