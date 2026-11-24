import { withEmptyState } from '../empty-state/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './ArtistListPanel.vue';

export const name = 'mono.artist-panel';
export const inject = ['mono.empty-state', 'mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('artists.navigation', target => target.register({
    kind: 'single',
    component: withEmptyState(View, ctx),
    children: { 'artists.header-actions': { kind: 'list' } },
  })));
}
