import { subscribeTrackUpdates } from '../track-info/subscriptions';
import { createLibraryState } from './state';
import type { LibraryService } from './types';
import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CoreLibrary} from '../../../packages/plugin-contracts/src/library';
import {artistNames} from '../../utils/artist';
import { runLibraryScan } from './services/libraryScan';
import { createScanProgressSubscription } from './services/scanProgress';

export function createLibraryPlugin(backend:CoreLibrary):Plugin<void> {
  return {
    name:'mono.library',
    async apply(ctx:Context) {
      let active = true;
      const subscriptions=new Set<()=>void>();
      ctx.effect(() => () => {
        active=false;const failures:unknown[]=[];
        for(const stop of [...subscriptions]){try{stop();}catch(error){failures.push(error);}}
        if(failures.length)throw new AggregateError(failures,'Library event cleanup failed');
      });
      const subscribe=async (register:(current:()=>boolean)=>Promise<()=>void>):Promise<()=>void> => {
        if(!active)throw new Error('Core library service has stopped');
        let listening=true;
        let unlisten:()=>void;
        try { unlisten=await register(()=>active && listening); }
        catch(error) {
          if(!active)throw new Error('Core library service has stopped');
          throw error;
        }
        const stop=()=>{if(!listening)return;listening=false;subscriptions.delete(stop);unlisten();};
        if(!active){stop();throw new Error('Core library service has stopped');}
        subscriptions.add(stop);return stop;
      };
      const run = async <T>(read:() => Promise<T>):Promise<T> => {
        if (!active) throw new Error('Core library service has stopped');
        try {
          const result = await read();
          if (!active) throw new Error('Core library service has stopped');
          return result;
        } catch(error) {
          if (!active) throw new Error('Core library service has stopped');
          throw error;
        }
      };
      const read = (method:'list'|'latest'|'recent') => run(async () => {
        const tracks = await backend[method]();
        return tracks.map(track => ({...track,artist:artistNames(track.artist)}));
      });
      const state = createLibraryState(backend);
      const scanProgress = createScanProgressSubscription(backend);
      ctx.effect(() => () => scanProgress.dispose());
      ctx.effect(() => () => state.dispose());
      await state.initialize();
      subscribeTrackUpdates(ctx, state.patch);
      const scan = {
        onScanProgress: scanProgress.subscribe,
        startScan: (paths: string[]) => run(() => backend.startScan(paths)),
        scanResult: (jobId: string) => run(() => backend.scanResult(jobId)),
        cancelScan: (jobId: string) => run(() => backend.cancelScan(jobId)),
      };
      ctx.provide('mono.library',{
        state: state.controller,
        waitForRefresh: state.waitForRefresh,
        directories:()=>run(()=>backend.directories()),
        setDirectories:async paths=>{ const result=await run(()=>backend.setDirectories(paths)); await run(()=>state.controller.refresh()); return result; },
        on:(topic,listener)=>subscribe(current=>backend.on(topic,payload=>{if(current())listener(payload);})),
        ...scan,
        runScan:(paths,current,started)=>runLibraryScan(scan,paths,()=>active && current(),started),
        watchFolders:enabled=>run(()=>backend.watchFolders(enabled)),
        scanState:()=>run(()=>backend.scanState()),
        play: input => run(() => backend.play(input)),
        overview: () => run(() => backend.overview()),
        folderSummaries: directories => run(() => backend.folderSummaries(directories)),
        list:() => read('list'),latest:() => read('latest'),
        recent:() => read('recent'),
        listArtistTracks: (name, query) => run(() => backend.listArtistTracks(name, query)),
        listAlbumTracks: (name, query) => run(() => backend.listAlbumTracks(name, query)),
        listFolderTracks: (path, query) => run(() => backend.listFolderTracks(path, query)),
        search:query => run(() => backend.search(query)),
        statistics:input => run(() => backend.statistics(input)),
      });
    },
  };
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.library':LibraryService }
}
