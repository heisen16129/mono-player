import { createSourceCatalog } from './catalog';
import type { SourcesService } from './types';
import type {} from './events';
import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CoreSources} from '../../../packages/plugin-contracts/src/sources';
export function createSourcesPlugin(backend:CoreSources):Plugin<void> {
  return {name:'mono.sources',apply(ctx:Context){
    let active=true;ctx.effect(()=>()=>{active=false;});
    const run=async<T>(operation:()=>Promise<T>):Promise<T>=>{
      if(!active)throw new Error('Core sources service has stopped');
      try{
        const result=await operation();
        if(!active)throw new Error('Core sources service has stopped');
        return result;
      }catch(error){if(!active)throw new Error('Core sources service has stopped');throw error;}
    };
    const catalog = createSourceCatalog(backend);
    ctx.effect(() => () => catalog.dispose());
    ctx.effect(() => ctx.on('mono/sources/changed', () => { void catalog.refresh(); }));
    ctx.provide('mono.sources',{
      catalog: catalog.controller,
      resolveCover:track=>run(()=>backend.resolveCover(track)),
      search:(input,options)=>run(()=>backend.search(input,options)),
      resolveLyrics:(track,playbackGuard)=>run(()=>backend.resolveLyrics(track,playbackGuard)),
      qualities:track=>run(()=>backend.qualities(track)),
      listSources:input=>run(()=>backend.listSources(input)),
    });
    void catalog.refresh();
  }};
}

declare module '@deepseek-ai/cordis/lib/types/context' {interface Context {'mono.sources':SourcesService}}
