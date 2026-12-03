import { subscribeTrackUpdates } from '../track-info/subscriptions';
import { createLibraryState } from './state';
import type { LibraryService } from './types';
import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CoreLibrary} from '../../../packages/plugin-contracts/src/library';
import {artistNames} from '../../utils/artist';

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
      const read = (method:'list'|'latest') => run(async () => {
        const tracks = await backend[method]();
        return tracks.map(track => ({...track,artist:artistNames(track.artist)}));
      });
      const state = createLibraryState(backend);
      ctx.effect(() => () => state.dispose());
      await state.initialize();
      subscribeTrackUpdates(ctx, state.patch);
      ctx.provide('mono.library',{
        state: state.controller,
        directories:()=>run(()=>backend.directories()),
        setDirectories:async paths=>{ const result=await run(()=>backend.setDirectories(paths)); await run(()=>state.controller.refresh()); return result; },
        on:(topic,listener)=>subscribe(current=>backend.on(topic,()=>{if(current())listener();})),
        onScanProgress:listener=>subscribe(current=>backend.onScanProgress(progress=>{if(current())listener(progress);})),
        startScan:paths=>run(()=>backend.startScan(paths)),
        scanResult:jobId=>run(()=>backend.scanResult(jobId)),
        cancelScan:jobId=>run(()=>backend.cancelScan(jobId)),
        watchFolders:enabled=>run(()=>backend.watchFolders(enabled)),
        scanState:()=>run(()=>backend.scanState()),
        list:() => read('list'),latest:() => read('latest'),
        recent:() => run(() => backend.recent()),
        search:query => run(() => backend.search(query)),
        statistics:input => run(() => backend.statistics(input)),
      });
    },
  };
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.library':LibraryService }
}
