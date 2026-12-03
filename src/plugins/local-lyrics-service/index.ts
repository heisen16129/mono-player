import { registerLocalPlaybackLyrics } from './playback';
import type { TrackUpdate } from '../../types/trackUpdate';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { LocalLyricsSource } from '../../../packages/plugin-contracts/src/lyrics';

export function createLocalLyricsPlugin(resolve: LocalLyricsSource['resolve']): Plugin<void> {
  return {
    name: 'mono.local-lyrics-service',
    apply(ctx: Context) {
      let active = true;
      ctx.effect(() => () => { active = false; });
      const source: LocalLyricsSource = {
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
      };
      const subscribeUpdates = registerLocalPlaybackLyrics(ctx, source);
      ctx.provide('mono.local-lyrics-service', { ...source, subscribeUpdates });
    },
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.local-lyrics-service': LocalLyricsSource & { subscribeUpdates(listener: (update: TrackUpdate) => void): () => void } }
}
