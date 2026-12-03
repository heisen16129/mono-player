import type {CorePlayback} from '../../../packages/plugin-contracts/src/playback';
import type {DesktopPlaybackAction} from '../../../packages/plugin-contracts/src/desktop-actions';
export type DesktopActionHandler=(action:DesktopPlaybackAction,service:CorePlayback,current:()=>boolean)=>Promise<void>|void;

export async function listenDesktopActions(service:CorePlayback,current:()=>boolean,handle:DesktopActionHandler,onReady:()=>Promise<void>|void=()=>{}):Promise<()=>void>{
  let active=true,dirty=false,pending:Promise<void>|undefined;
  const live=()=>active && current();
  const drain=():Promise<void>=>{
    dirty=true;if(pending)return pending;
    pending=Promise.resolve().then(async()=>{
      while(live() && dirty){
        dirty=false;const started=performance.now(),item=await service.takeDesktopAction();
        if(!live())return;
        if(item){
          const allowed=()=>live() && performance.now()-started<item.validForMs;
          if(allowed())try{if(item.action==='ready')await onReady();else await handle(item.action,service,allowed);}catch{if(live())console.warn('Desktop playback action failed');}
          dirty=true;
        }
      }
    }).catch(()=>{if(live())console.warn('Desktop action queue is unavailable');}).finally(()=>{pending=undefined;if(live() && dirty)void drain();});
    return pending;
  };
  const unlisten=await service.on('desktopAction',()=>{void drain();});
  const stop=()=>{if(!active)return;active=false;dirty=false;unlisten();};
  if(!live()){stop();return stop;}
  void drain();return stop;
}
