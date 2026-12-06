import { createDownloadState } from './state';
import type { DownloadService } from './types';
import type {} from '../notifications';
import { registerDownloadUI } from './ui';
import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CoreDownloads,DownloadQueueEvent} from '../../../packages/plugin-contracts/src/downloads';

export function createDownloadsPlugin(backend:CoreDownloads):Plugin<void> {
  return {name:'mono.download-service',async apply(ctx:Context){
    ctx.inject(['mono.slots', 'mono.track-table'], registerDownloadUI);
    let active=true;
    const subscriptions=new Set<()=>void>();
    ctx.effect(()=>()=>{
      active=false;const failures:unknown[]=[];
      for(const stop of [...subscriptions]){try{stop();}catch(error){failures.push(error);}}
      if(failures.length)throw new AggregateError(failures,'Downloads event cleanup failed');
    });
    const run=async<T>(operation:()=>Promise<T>):Promise<T>=>{
      if(!active)throw new Error('Core downloads service has stopped');
      try {
        const result=await operation();
        if(!active)throw new Error('Core downloads service has stopped');
        return result;
      } catch(error) {
        if(!active)throw new Error('Core downloads service has stopped');
        throw error;
      }
    };
    const state = createDownloadState(backend, (message, variant) => ctx.get('mono.notifications')?.show(message, variant));
    ctx.effect(() => () => state.dispose());
    await state.initialize();
    const mutate = async <T>(operation: () => Promise<T>) => { const result = await run(operation); await run(() => state.refreshIfOpen()); return result; };
    ctx.provide('mono.downloads',{
      state: state.controller,
      snapshot:()=>run(()=>state.controller.refresh()),
      statuses:keys=>run(()=>backend.statuses(keys)),
      enqueue:request=>mutate(()=>backend.enqueue(request)),
      pause:id=>mutate(()=>backend.pause(id)),
      resume:id=>mutate(()=>backend.resume(id)),
      retry:id=>mutate(()=>backend.retry(id)),
      clearRecord:id=>mutate(()=>backend.clearRecord(id)),
      reveal:id=>run(()=>backend.reveal(id)),
      deleteFiles:id=>mutate(()=>backend.deleteFiles(id)),
      saveLyrics:request=>run(()=>backend.saveLyrics(request)),
      saveCover:request=>run(()=>backend.saveCover(request)),
      async onEvent(listener:(event:DownloadQueueEvent)=>void){
        if(!active)throw new Error('Core downloads service has stopped');
        let listening=true;
        let unlisten:()=>void;
        try { unlisten=await backend.onEvent(event=>{if(active && listening)listener(event);}); }
        catch(error) {
          if(!active)throw new Error('Core downloads service has stopped');
          throw error;
        }
        const stop=()=>{if(!listening)return;listening=false;subscriptions.delete(stop);unlisten();};
        if(!active){stop();throw new Error('Core downloads service has stopped');}
        subscriptions.add(stop);return stop;
      },
    });
  }};
}
declare module '@deepseek-ai/cordis/lib/types/context' {interface Context {'mono.downloads':DownloadService}}
