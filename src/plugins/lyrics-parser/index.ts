import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { LyricsParser } from '../../../packages/plugin-contracts/src/lyrics';

export function createLyricsParserPlugin(parse: LyricsParser['parse']): Plugin<void> {
  return {
    name: 'mono.lyrics-parser',
    apply(ctx: Context) {
      let active = true;
      ctx.effect(() => () => { active = false; });
      ctx.provide('mono.lyrics.parser', {
        async parse(input) {
          if (!active) throw new Error('Lyrics parser has stopped');
          const document = await parse(input);
          if (!active) throw new Error('Lyrics parser has stopped');
          return document;
        },
      });
    },
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.lyrics.parser': LyricsParser }
}
