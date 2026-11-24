import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import View from './Surface.vue';
import LyricsRendererHost from './components/LyricsRendererHost.vue';
import type {} from '../ui-slots';
import { createLyricsPresentation } from './presentation';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';
import { createBackgroundMedia } from '../../services/backgroundMedia';
import { withBackgroundMedia } from '../../composables/useBackgroundResource';

export const name = 'mono.lyrics-page';
export const inject = ['mono.slots', 'mono.remote-client'];
export async function apply(ctx: Context) {
  await (ctx as RemoteContext).remote.$mount({namespace: 'mono.settings', methods:['read','update']});
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.wallpaper-engine-access', methods: ["listWallpaperEngineProjects", "startWallpaperEngineScene", "getWallpaperEngineSceneStatus", "stopWallpaperEngineScene"] });
  const presentation = createLyricsPresentation();
  const surface = withPluginContext(withBackgroundMedia(View, createBackgroundMedia(ctx)), ctx);
  ctx.provide('mono.lyrics-page.presentation', presentation);
  ctx.effect(() => () => presentation.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('lyrics.page', target => target.register({
    kind: 'single', component: withArtwork(surface, ctx), bindings: { presentation }, children: { 'lyrics.renderer': { kind: 'chain' }, 'lyrics.search': { kind: 'single' } },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('lyrics.renderer', target => target.register({
    kind: 'chain', priority: -100, component: LyricsRendererHost,
    select: owner => owner.plugin ? {} : null,
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.lyrics-page.presentation': LyricsPresentation }
}
