import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import { lyricsDocument } from '../../../packages/plugin-contracts/src/lyrics';
import type { LyricLine } from '../../types/music';
import { createLyricsParserPlugin } from './index';

export function createRemoteLyricsParserPlugin(): Plugin<void> {
  return { name: 'mono.lyrics-parser', inject: ['mono.remote-client'], async apply(ctx: Context) {
    const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.local-lyrics-host-service', methods: ['parseLyrics'] });
    await ctx.plugin(createLyricsParserPlugin(async input => lyricsDocument(await remote.parseLyrics<LyricLine[]>(input))));
  } };
}
