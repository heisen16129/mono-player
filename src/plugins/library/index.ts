import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CoreLibrary} from '../../../packages/plugin-contracts/src/library';
import {artistNames} from '../../utils/artist';

export function createLibraryPlugin(backend:CoreLibrary):Plugin<void> {
  return {
    name:'mono.library',
    apply(ctx:Context) {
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
      ctx.provide('mono.library',{
        directories:()=>run(()=>backend.directories()),
        setDirectories:paths=>run(()=>backend.setDirectories(paths)),
        on:(topic,listener)=>subscribe(current=>backend.on(topic,()=>{if(current())listener();})),
        onScanProgress:listener=>subscribe(current=>backend.onScanProgress(progress=>{if(current())listener(progress);})),
        startScan:paths=>run(()=>backend.startScan(paths)),
        scanResult:jobId=>run(()=>backend.scanResult(jobId)),
        cancelScan:jobId=>run(()=>backend.cancelScan(jobId)),
        scanState:()=>run(()=>backend.scanState()),
        list:() => read('list'),latest:() => read('latest'),
        recent:() => run(() => backend.recent()),
        favorites:() => run(() => backend.favorites()),
        playlists:() => run(() => backend.playlists()),
        addFavorite:track => run(() => backend.addFavorite(track)),
        removeFavorite:id => run(() => backend.removeFavorite(id)),
        createPlaylist:(name,tracks,cover) => run(() => backend.createPlaylist(name,tracks,cover)),
        renamePlaylist:(id,name) => run(() => backend.renamePlaylist(id,name)),
        updatePlaylistCover:(id,cover) => run(() => backend.updatePlaylistCover(id,cover)),
        deletePlaylist:id => run(() => backend.deletePlaylist(id)),
        editPlaylistTracks:(id,tracks,add) => run(() => backend.editPlaylistTracks(id,tracks,add)),
        search:query => run(() => backend.search(query)),
        statistics:input => run(() => backend.statistics(input)),
      });
    },
  };
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.library':CoreLibrary }
}
