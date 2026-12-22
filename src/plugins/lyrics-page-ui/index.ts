import { registerLyricsPageShortcuts } from './shortcuts';
import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import pluginStyle1 from './styles/app-layout.css?inline';
import pluginStyle2 from './styles/responsive.css?inline';
import pluginStyle3 from './styles/document.css?inline';
import { combineLyricsPageService, createLyricsPageActions, type LyricsPageService } from './actions';
import { lyricsPageEnvironment } from './actionsPlatform';
import SettingsActions from './SettingsActions.vue';
import LyricsSyncAction from './LyricsSyncAction.vue';
import FullscreenAction from './FullscreenAction.vue';
import WallpaperAction from './WallpaperAction.vue';
import type {} from '../track-cover';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import View from './Surface.vue';
import LyricsRendererHost from './components/LyricsRendererHost.vue';
import type {} from '../ui-slots';
import { createLyricsPresentation } from './presentation';
import { createLyricsPageLayerService, type LyricsPageLayerService } from './backgroundOnly';
import { createBackgroundMedia } from '../../platform/backgroundMedia';
import { withBackgroundMedia } from '../../composables/useBackgroundResource';

export const name = 'mono.lyrics-page-ui';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 4 }, { css: pluginStyle1, order: 21 }, { css: pluginStyle2, order: 38 }, { css: pluginStyle3, order: 125 }]);
  await (ctx as RemoteContext).remote.$mount({namespace: 'mono.settings-host-service', methods:['read','update'],events:['changed']});
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.wallpaper-engine-host-service', methods: ["listWallpaperEngineProjects", "startWallpaperEngineScene", "getWallpaperEngineSceneStatus", "stopWallpaperEngineScene", "startWallpaperEngineWebBackground", "stopWallpaperEngineWebBackground"] });
  const actions=createLyricsPageActions(lyricsPageEnvironment());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('window.controls.actions', slot => slot.register({
    kind: 'list', id: name + '.fullscreen', order: 10, component: withPluginContext(FullscreenAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('window.controls.actions', slot => slot.register({
    kind: 'list', id: name + '.wallpaper', order: 5, component: withPluginContext(WallpaperAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', slot => slot.register({
    kind: 'list', id: name + '.sync', order: 45, component: withPluginContext(LyricsSyncAction, ctx),
  })));
  ctx.effect(()=>()=>actions.dispose());
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('lyrics.menu.actions',slot=>slot.register({kind:'list',id:name,order:10,component:withPluginContext(SettingsActions,ctx)})));
  const presentation = createLyricsPresentation();
  const surface = withPluginContext(withBackgroundMedia(View, createBackgroundMedia(ctx)), ctx);
  const service = combineLyricsPageService(presentation, actions);
  ctx.provide('mono.lyrics-page-ui.presentation', service);
  registerLyricsPageShortcuts(ctx, service);
  const layers = createLyricsPageLayerService(moveBackground => {
    if (!presentation.getSnapshot().isLyricsOpen) presentation.toggle({ moveBackground });
  });
  ctx.provide('mono.lyrics-page-ui.layers', layers);
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'lyrics.page',
    navigation: { kind: 'overlay', reveal: () => layers.open() },
    resolve: (_context, props) => ({ key: 'lyrics.page', props }),
  }));
  ctx.effect(() => () => presentation.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('lyrics.page', target => target.register({
    kind: 'single', component: withArtwork(surface, ctx), bindings: { presentation }, children: { 'lyrics.renderer': { kind: 'chain' }, 'lyrics.effects': { kind: 'list' }, 'lyrics.menu.actions': { kind: 'list' } },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('lyrics.renderer', target => target.register({
    kind: 'chain', priority: -100, component: LyricsRendererHost,
    select: owner => owner.plugin ? {} : null,
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.lyrics-page-ui.presentation': LyricsPageService;
    'mono.lyrics-page-ui.layers': LyricsPageLayerService;
  }
}
