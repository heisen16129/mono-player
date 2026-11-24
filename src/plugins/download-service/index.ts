import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CoreDownloads,DownloadQueueEvent} from '../../../packages/plugin-contracts/src/downloads';

export function createDownloadsPlugin(backend:CoreDownloads):Plugin<void> {
  return {name:'mono.download-service',apply(ctx:Context){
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
    ctx.provide('mono.downloads',{
      snapshot:()=>run(()=>backend.snapshot()),
      enqueue:request=>run(()=>backend.enqueue(request)),
      pause:id=>run(()=>backend.pause(id)),
      resume:id=>run(()=>backend.resume(id)),
      retry:id=>run(()=>backend.retry(id)),
      clearRecord:id=>run(()=>backend.clearRecord(id)),
      reveal:id=>run(()=>backend.reveal(id)),
      deleteFiles:id=>run(()=>backend.deleteFiles(id)),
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
declare module '@deepseek-ai/cordis/lib/types/context' {interface Context {'mono.downloads':CoreDownloads}}
