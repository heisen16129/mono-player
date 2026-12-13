import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/responsive-layout.css?inline';
import pluginStyle1 from './styles/responsive.css?inline';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import type { Context } from '@deepseek-ai/cordis';
import ClassicLyricsPreview from './components/ClassicLyricsPreview.vue';
import ClassicLyricsRenderer from './ClassicRenderer.vue';
import type { LyricsRendererPlugin } from './types/lyricsRenderer';
import { observeExternalLyricsRenderers } from './externalPackages';
import type {} from '../ui-slots';
import { DEFAULT_LYRICS_RENDERER_ID, getLyricsRenderer, listLyricsRenderers, registerLyricsRenderer } from './registry';

const classicLyricsRenderer: LyricsRendererPlugin = {
  id: DEFAULT_LYRICS_RENDERER_ID,
  name: '经典歌词',
  nameEn: 'Classic lyrics',
  description: '保留播放器当前的双栏歌词布局和同步滚动。',
  component: ClassicLyricsRenderer,
  previewComponent: ClassicLyricsPreview,
  ownsSurface: true,
  defaultConfig: {animation:true, showCover:true, fadeInactiveLyrics:true, lyricFadeStrength:78},
  configSchema: {fields:[
    {key:'animation',label:'歌词过渡动画',type:'switch',defaultValue:true},
    {key:'showCover',label:'显示封面',type:'switch',defaultValue:true},
    {key:'fadeInactiveLyrics',label:'远处歌词渐淡',type:'switch',defaultValue:true},
    {key:'lyricFadeStrength',label:'渐淡强度 (%)',type:'range',min:0,max:100,step:1,defaultValue:78,visibleWhen:{key:'fadeInactiveLyrics',equals:true}},
  ]},
};

export const name = 'mono.lyrics-renderers';
export const inject = ['mono.remote-client', 'mono.empty-state', 'mono.default-cover', 'mono.slots'];
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 31 }, { css: pluginStyle1, order: 34 }]);

  ctx.effect(() => registerLyricsRenderer({ ...classicLyricsRenderer, component: withEmptyState(withDefaultCover(classicLyricsRenderer.component, ctx), ctx) }, true));
  ctx.provide('mono.lyrics.renderers', { get: getLyricsRenderer, list: listLyricsRenderers });
  ctx.effect(() => observeExternalLyricsRenderers(ctx));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.lyrics.renderers': { get: typeof getLyricsRenderer; list: typeof listLyricsRenderers };
  }
}
