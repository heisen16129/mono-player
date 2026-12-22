import { Service, type Context } from '@deepseek-ai/cordis';
import { clientRevision } from '../../plugin-host/loader/clientUpdateHandoffs';
import { registerLyricsBackground } from './backgrounds/registry';
import { getLyricsRenderer, listLyricsRenderers, registerLyricsRenderer } from './registry';
import type { LyricsRendererPlugin } from './types/lyricsRenderer';

export class LyricsRendererRegistry extends Service {
  constructor(ctx: Context) { super(ctx, 'mono.lyrics.renderers'); }
  get = getLyricsRenderer;
  list = listLyricsRenderers;
  registerBackground = registerLyricsBackground;
  register(renderer: LyricsRendererPlugin) {
    return registerLyricsRenderer(renderer, false, clientRevision(this.ctx));
  }
}
