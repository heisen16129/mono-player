import { withSpinnerIcon } from '../spinner-icon/vue';
import { withDefaultCover } from '../default-cover/vue';
import { createArtworkResources } from '../../services/artworkResources';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../timer';
import View from './AppPlayerSurface.vue';
import HotZone from './HotZone.vue';
import PlaybackControls from './PlaybackControls.vue';
import { createPlaybackBarPresentation } from './presentation';
import { createPlaybackBarClock } from './platform';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';

export const name = 'mono.playback-bar';
export const inject = ['mono.spinner-icon', 'mono.default-cover', 'mono.slots', 'mono.playback', 'mono.timer'];
export function apply(ctx: Context) {
  const ViewWithDefaultCover = withSpinnerIcon(withDefaultCover(View, ctx, ['getController']), ctx, ['getController']);

  const presentation = createPlaybackBarPresentation(createPlaybackBarClock(ctx['mono.timer']));
  const artworkResources = createArtworkResources(ctx);
  ctx.provide('mono.playback-bar.presentation', presentation);
  ctx.effect(() => () => presentation.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.controls', target => target.register({
    kind: 'single', component: withSpinnerIcon(PlaybackControls, ctx),
    children: { 'player.actions': { kind: 'list' }, 'player.controls.extra': { kind: 'list' }, 'player.trailing-actions': { kind: 'list' } },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.bar', target => target.register({
    kind: 'single', component: ViewWithDefaultCover, bindings: { presentation, artworkResources }, children: { 'player.controls': { kind: 'single' } },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', target => target.register({
    kind: 'list', id: name, order: 40, component: HotZone, bindings: { presentation },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.playback-bar.presentation': PlaybackBarPresentation }
}
