import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { LocalLyricsSource } from '../../../packages/plugin-contracts/src/lyrics';

export function createLocalLyricsPlugin(resolve: LocalLyricsSource['resolve']): Plugin<void> {
  return {
    name: 'mono.lyrics-local',
    apply(ctx: Context) {
      let active = true;
      ctx.effect(() => () => { active = false; });
      ctx.provide('mono.lyrics.local', {
        async resolve(track) {
          if (!active) throw new Error('Local lyrics source has stopped');
          let lyrics;
          try { lyrics = await resolve(track); }
          catch (error) {
            if (!active) throw new Error('Local lyrics source has stopped');
            throw error;
          }
          if (!active) throw new Error('Local lyrics source has stopped');
          return lyrics;
        },
      });
    },
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.lyrics.local': LocalLyricsSource }
}
