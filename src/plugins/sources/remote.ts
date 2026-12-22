import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/sources-remote.json';
import type { SourceSearchResult } from '../../../packages/plugin-contracts/src/sources';
import { createSourcesPlugin } from './index';
import type {} from '../ui-slots';

export function createRemoteSourcesPlugin(): Plugin<void> {
  return {
    name: 'mono.sources', inject: clientInject(monoClientPackage),
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ["listSources", "search", "qualities", "resolveLyrics", "resolveCover"] satisfies (keyof typeof contract.methods)[], events: ['sourcesChanged'] });
      await ctx.plugin(createSourcesPlugin({
        listSources: input => remote.listSources(input),
        search: async (input,options) => JSON.parse(await remote.search<string>(input,options)) as SourceSearchResult,
        resolveLyrics: (track, playbackGuard) => remote.resolveLyrics({ sourceId:track.providerId,trackId:track.id, sourceRaw:track.sourceRaw ?? null, ...(playbackGuard ? { playbackGuard } : {}) }),
        qualities: track => remote.qualities({ sourceId:track.providerId,trackId:track.id,sourceRaw:track.sourceRaw ?? null }),
        resolveCover: track => remote.resolveCover({ sourceId:track.providerId,trackId:track.id,sourceRaw:track.sourceRaw ?? null }),
      }, async change => {
        const subscription = await remote.$subscribe('sourcesChanged', change);
        void subscription.done.catch(() => {});
        return () => { void subscription.close().catch(() => {}); };
      }));
    },
  };
}
