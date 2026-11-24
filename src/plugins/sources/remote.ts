import type {} from './events';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/sources-remote.json';
import type { SourceSearchResult } from '../../../packages/plugin-contracts/src/sources';
import { createSourcesPlugin } from './index';

export function createRemoteSourcesPlugin(): Plugin<void> {
  return {
    name: 'mono.sources', inject: ['mono.remote-client'],
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ["listSources", "search", "qualities", "resolveLyrics", "resolveCover"] satisfies (keyof typeof contract.methods)[], events: ['sourcesChanged'] });
      let active=true;
      const subscription=await remote.$subscribe('sourcesChanged',()=>{if(active)ctx.emit('mono/sources/changed');});
      void subscription.done.catch(error=>{if(active)console.warn('Source event subscription failed',error);});
      ctx.effect(()=>()=>{active=false;return subscription.close().catch(()=>{});});
      await ctx.plugin(createSourcesPlugin({
        listSources: input => remote.listSources(input),
        search: async (input,options) => JSON.parse(await remote.search<string>(input,options)) as SourceSearchResult,
        resolveLyrics: (track, playbackGuard) => remote.resolveLyrics({ sourceId:track.providerId,trackId:track.id, sourceRaw:track.sourceRaw ?? null, ...((track.sourceRaw as {detail?:unknown})?.detail?{detail:(track.sourceRaw as {detail:unknown}).detail}:{}), ...(playbackGuard ? { playbackGuard } : {}) }),
        qualities: track => remote.qualities({ sourceId:track.providerId,trackId:track.id,sourceRaw:track.sourceRaw ?? null }),
        resolveCover: track => remote.resolveCover({ sourceId:track.providerId,trackId:track.id,sourceRaw:track.sourceRaw ?? null }),
      }));
    },
  };
}
