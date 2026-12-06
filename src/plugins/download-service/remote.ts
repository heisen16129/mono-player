import * as sourcesContract from '../../../packages/plugin-contracts/src/sources-remote.json';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { DownloadQueueEvent } from '../../../packages/plugin-contracts/src/downloads';
import * as contract from '../../../packages/plugin-contracts/src/downloads-remote.json';
import { createDownloadsPlugin } from './index';
import { encodeCover } from './remoteCodec';

export function createRemoteDownloadsPlugin(): Plugin<void> {
  return {
    name: 'mono.download-service',
    inject: ['mono.remote-client'],
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: Object.keys(contract.methods), events: Object.keys(contract.events) });
      let sourceClient:ReturnType<RemoteContext['remote']['$mount']>|undefined;
      async function enqueue(request:import('../../../packages/plugin-contracts/src/downloads').DownloadRequest):Promise<{taskId:string}>{
        const sourceId=request.track.sourceProviderId,trackId=request.track.sourceId;
        const online=sourceId?.startsWith('mono-provider:');
        if(online && !trackId)throw new Error('Missing source track identity');
        const pending=sourceClient??=(ctx as RemoteContext).remote.$mount({namespace:sourcesContract.serviceId,methods:['downloadMusic']});
        let source:Awaited<typeof pending>;
        try{source=await pending;}catch(error){if(sourceClient===pending)sourceClient=undefined;throw error;}
        return source.downloadMusic({usePlaybackSource:request.usePlaybackSource??false,...(online?{sourceId,trackId}:{url:request.track.path}),downloadDir:request.downloadDir,track:request.track,qualityId:request.preferredQuality??null,qualityFallback:request.qualityFallback??null,lyricFormat:request.lyricFormat??null,trackLyrics:request.trackLyrics??null});
      }
      await ctx.plugin(createDownloadsPlugin({
        onEvent: async listener => {
          let active = true;
          const receive = (event: unknown) => { if (active) listener(event as DownloadQueueEvent); };
          const status = await remote.$subscribe('event', receive);
          const close = (subscription: typeof status) => { void subscription.close().catch(() => {}); };
          const progress = await remote.$subscribe('progress', receive).catch(error => {
            active = false;
            close(status);
            throw error;
          });
          for (const subscription of [status, progress]) {
            void subscription.done.catch(error => { if (active) console.warn('Downloads event subscription failed', error); });
          }
          return () => { active = false; close(status); close(progress); };
        },
        snapshot: () => remote.snapshot({}), statuses: keys => remote.statuses({ keys }), enqueue,
        pause: async id => { await remote.pause({ id }); }, resume: async id => { await remote.resume({ id }); },
        retry: async id => { await remote.retry({ id }); }, clearRecord: async id => { await remote.clearRecord({ id }); },
        reveal: async id => { await remote.reveal({ id }); }, deleteFiles: async id => { await remote.deleteFiles({ id }); },
        saveLyrics: request => remote.saveLyrics(request), saveCover: request => remote.saveCover(encodeCover(request)),
      }));
    },
  };
}
