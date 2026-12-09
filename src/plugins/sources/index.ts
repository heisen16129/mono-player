import { createSourceCatalog } from './catalog';
import type { SourcesService } from './types';
import type {Context,Plugin} from '@deepseek-ai/cordis';
import type {CoreSources} from '../../../packages/plugin-contracts/src/sources';
import type {} from './events';
export function createSourcesPlugin(backend:CoreSources, watchAvailability?: (change:()=>void)=>Promise<()=>void>):Plugin<void> {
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
    ctx.provide('mono.sources',{
      catalog: catalog.controller,
      resolveCover:track=>run(()=>backend.resolveCover(track)),
      search:(input,options)=>run(()=>backend.search(input,options)),
      resolveLyrics:(track,playbackGuard)=>run(()=>backend.resolveLyrics(track,playbackGuard)),
      qualities:track=>run(()=>backend.qualities(track)),
      listSources:input=>run(()=>catalog.listSources(input)),
    });
    let pending = false, refreshAgain = false, unsubscribe: (()=>void) | undefined;
    async function refresh() {
      if (!active) return;
      if (pending) { refreshAgain = true; return; }
      pending = true;
      do {
        refreshAgain = false;
        await Promise.allSettled([
          catalog.listSources({ capability: 'music' }),
          catalog.listSources({ capability: 'lyrics' }),
        ]);
      } while (active && refreshAgain);
      pending = false;
    }
    ctx.effect(() => () => unsubscribe?.());
    void (async () => {
      try {
        unsubscribe = await watchAvailability?.(() => {
          if (!active) return;
          void refresh();
          ctx.emit('mono/sources/changed');
        });
      } catch (error) {
        if (active) console.warn('Source availability subscription failed', error);
      }
      if (active) await refresh();
      else unsubscribe?.();
    })();
  }};
}

declare module '@deepseek-ai/cordis/lib/types/context' {interface Context {'mono.sources':SourcesService}}
