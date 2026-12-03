import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { CoreLibrary, LibraryDirectorySnapshot, LibraryScanProgress } from '../../../packages/plugin-contracts/src/library';
import * as contract from '../../../packages/plugin-contracts/src/library-remote.json';
import { createLibraryPlugin } from './index';

const methods = ["list", "latest", "recent", "search", "statistics", "directories", "setDirectories", "startScan", "scanResult", "cancelScan", "scanState", "watchFolders"] as const satisfies readonly (keyof typeof contract.methods)[];
type DataMethod = typeof methods[number];
type LocalBackend = Omit<CoreLibrary, DataMethod | 'on' | 'onScanProgress'>;

/** Backend adapters are assembled inside the authenticated consumer context. */
export function createRemoteLibraryPlugin(backend: LocalBackend): Plugin<void> {
  return {
    name: 'mono.library',
    inject: ['mono.remote-client'],
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods, events: Object.keys(contract.events).filter(topic => topic !== 'playlistsChanged' && topic !== 'favoritesChanged') });
      const subscribe = async (topic: keyof typeof contract.events, listener: () => void | Promise<void>) => {
        let active = true;
        const subscription = await remote.$subscribe(topic, () => { if (active) return listener(); });
        void subscription.done.catch(error => { if (active) console.warn('Library event subscription failed', error); });
        return () => { active = false; void subscription.close().catch(() => {}); };
      };
      await ctx.plugin(createLibraryPlugin({
        ...backend,
        on: (topic, listener) => subscribe(topic, listener),
        onScanProgress: async listener => {
          let active=true, revision=0;
          const stop=await subscribe('scanProgress', async () => {
            const request=++revision;
            const progress=await remote.scanState<LibraryScanProgress>({});
            if(active && request===revision)listener(progress);
          });
          return () => { active=false; revision++; stop(); };
        },
        watchFolders: enabled => remote.watchFolders({enabled}),
        directories: () => remote.directories({}),
        setDirectories: async paths => JSON.parse(await remote.setDirectories<string>({ paths })) as LibraryDirectorySnapshot,
        startScan: paths => remote.startScan({ paths }), scanResult: jobId => remote.scanResult({ jobId }),
        cancelScan: jobId => remote.cancelScan({ jobId }), scanState: () => remote.scanState({}),
        list: () => remote.list({}), latest: () => remote.latest({}), recent: () => remote.recent({}),
        search: query => remote.search({ query }), statistics: input => remote.statistics(input),
      }));
    },
  };
}
