import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import pluginStyle1 from './styles/player-dock.css?inline';
import pluginStyle2 from './styles/responsive-layout.css?inline';
import pluginStyle3 from './styles/responsive.css?inline';
import { withArtwork } from '../../composables/useArtworkResource';
import { createPlaybackControlsView } from './controlsView';
import { withPluginContext } from '../remote-client/vue';
import { registerPlaybackBarState } from './state';
import { withSpinnerIcon } from '../spinner-icon/vue';
import { withDefaultCover } from '../default-cover/vue';
import { createArtworkResources } from '../track-cover/services/artworkResources';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './AppPlayerSurface.vue';
import PlaybackControls from './PlaybackControls.vue';
import SettingsActions from './SettingsActions.vue';
import { createPlaybackBarPresentation } from './presentation';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';

export const name = 'mono.playback-bar';
export const inject = ['mono.spinner-icon', 'mono.default-cover', 'mono.slots', 'mono.playback'];
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 17 }, { css: pluginStyle1, order: 25 }, { css: pluginStyle2, order: 32 }, { css: pluginStyle3, order: 33 }]);
  const ViewWithDefaultCover = withSpinnerIcon(withDefaultCover(withPluginContext(View, ctx), ctx), ctx);

  const presentation = createPlaybackBarPresentation();
  const artworkResources = createArtworkResources(ctx);
  for (const slotName of ['settings.lyrics.actions', 'lyrics.menu.actions']) ctx.effect(() => ctx['mono.slots'].whenDeclared(slotName, slot => slot.register({
    kind: 'list', id: name + '.display', order: 20, component: withPluginContext(SettingsActions, ctx),
  })));
  ctx.provide('mono.playback-bar.presentation', presentation);
  registerPlaybackBarState(ctx, presentation);
  ctx.effect(() => () => presentation.dispose());
  const controls=createPlaybackControlsView();
  ctx.provide('mono.playback-bar.controls',controls);
  ctx.effect(()=>()=>controls.dispose());
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('player.controls',target=>target.register({
    kind:'single',component:withPluginContext(withArtwork(withSpinnerIcon(PlaybackControls,ctx),ctx),ctx),
    children:{'player.favorite-actions':{kind:'list'},'player.transport-before':{kind:'list'},'player.transport-after':{kind:'list'},'player.actions':{kind:'list'},'player.secondary-actions':{kind:'list'}},
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.bar', target => target.register({
    kind: 'single', component: ViewWithDefaultCover, bindings: { presentation, artworkResources }, children: { 'player.cover': { kind: 'single' }, 'player.controls': { kind: 'single' } },
  })));

}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.playback-bar.presentation': PlaybackBarPresentation; 'mono.playback-bar.controls': ReturnType<typeof createPlaybackControlsView> }
}
