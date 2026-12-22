import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { CoreLibrary, LibraryDirectorySnapshot, LibraryScanProgress } from '../../../packages/plugin-contracts/src/library';
import * as contract from '../../../packages/plugin-contracts/src/library-remote.json';
import { createLibraryPlugin } from './index';

const methods = ["play", "overview", "folderSummaries", "list", "listArtistTracks", "listAlbumTracks", "listFolderTracks", "latest", "recent", "search", "statistics", "directories", "setDirectories", "startScan", "scanResult", "cancelScan", "scanState", "watchFolders"] as const satisfies readonly (keyof typeof contract.methods)[];
type DataMethod = typeof methods[number];
type LocalBackend = Omit<CoreLibrary, DataMethod | 'on' | 'onScanProgress'>;

/** Backend adapters are assembled inside the authenticated consumer context. */
export function createRemoteLibraryPlugin(backend: LocalBackend): Plugin<void> {
  return {
    name: 'mono.library',
    inject: clientInject(monoClientPackage),
    async apply(ctx: Context) {
      const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods, events: Object.keys(contract.events) });
      const subscribe = async (topic: keyof typeof contract.events, listener: (payload: unknown) => void | Promise<void>, closed?: (error: unknown) => void) => {
        let active = true;
        const subscription = await remote.$subscribe(topic, payload => { if (active) return listener(payload); });
        void subscription.done.then(
          () => closed?.(new Error('Scan result subscription closed')),
          error => { if (closed) closed(error); else if (active) console.warn('Library event subscription failed', error); },
        );
        return () => { active = false; void subscription.close().catch(() => {}); };
      };
      await ctx.plugin(createLibraryPlugin({
        ...backend,
        on: (topic, listener) => subscribe(topic, payload => listener(payload as { scanRevision: number } | null)),
        onScanProgress: (listener, closed) => subscribe('scanProgress', payload => listener(payload as LibraryScanProgress), closed),
        watchFolders: enabled => remote.watchFolders({enabled}),
        play: async input => { await remote.play(input, { timeoutMs: 30000 }); },
        directories: () => remote.directories({}),
        setDirectories: async paths => JSON.parse(await remote.setDirectories<string>({ paths })) as LibraryDirectorySnapshot,
        startScan: paths => remote.startScan({ paths }), scanResult: jobId => remote.scanResult({ jobId }),
        cancelScan: jobId => remote.cancelScan({ jobId }), scanState: () => remote.scanState({}),
        overview: () => remote.overview({}), folderSummaries: directories => remote.folderSummaries({ directories }),
        list: () => remote.list({}), latest: () => remote.latest({}), recent: () => remote.recent({}),
        listArtistTracks: (name, query) => remote.listArtistTracks({ name, query }),
        listAlbumTracks: (name, query) => remote.listAlbumTracks({ name, query }),
        listFolderTracks: (path, query) => remote.listFolderTracks({ path, query }),
        search: query => remote.search({ query }), statistics: input => remote.statistics(input),
      }));
    },
  };
}
