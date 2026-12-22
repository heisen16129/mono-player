import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';

export interface LyricsPageEnvironment {
  fullscreen:boolean; nativeControls:boolean; isFullscreen():Promise<boolean>; setFullscreen(value:boolean):Promise<void>;
  isMaximized():Promise<boolean>; maximize():Promise<void>; unmaximize():Promise<void>; settle():Promise<void>;
}
export const initialLyricsPageActions = {
  isFullscreen: false, syncOpen: false, timeOffset: 0, wallpaperAvailable: false, wallpaperInteractive: false,
};
export function createLyricsPageActions(environment:LyricsPageEnvironment) {
  let active=true,restoreMaximized=false;
  let snapshot={...initialLyricsPageActions};
  let pending:Promise<void>=Promise.resolve();
  const listeners=new Set<()=>void>();
  function publish(patch:Partial<typeof snapshot>){if(!active)return;snapshot={...snapshot,...patch};for(const listener of listeners)listener();}
  async function leaveFullscreen(){
    if(!environment.fullscreen)return;
    if(await environment.isFullscreen())await environment.setFullscreen(false);publish({isFullscreen:false});
    if(restoreMaximized){await environment.maximize();restoreMaximized=false;}
  }
  async function enterFullscreen(){
    if(!environment.fullscreen || await environment.isFullscreen())return;
    if(environment.nativeControls){restoreMaximized=await environment.isMaximized();if(restoreMaximized){await environment.unmaximize();await environment.settle();}}
    if(!active)return;
    await environment.setFullscreen(true);publish({isFullscreen:true});
  }
  function run(operation:()=>Promise<void>){
    const request=pending.then(async()=>{if(!active)return;await operation();});pending=request.catch(()=>{});return request;
  }
  return {getSnapshot:()=>snapshot,
    subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
    setSyncOpen(syncOpen:boolean){publish({syncOpen});},
    setWallpaperAvailable(wallpaperAvailable:boolean) {
      if (snapshot.wallpaperAvailable !== wallpaperAvailable) {
        publish({wallpaperAvailable, wallpaperInteractive: false});
      }
    },
    toggleWallpaperInteraction() {
      if (snapshot.wallpaperAvailable) publish({wallpaperInteractive: !snapshot.wallpaperInteractive});
    },
    setTimeOffset(timeOffset:number){publish({timeOffset});},
    shiftTiming(delta:number){publish({timeOffset:Math.round((snapshot.timeOffset+delta)*10)/10});},
    refreshFullscreen:()=>run(async()=>{if(environment.fullscreen)publish({isFullscreen:await environment.isFullscreen()});}),
    closeFullscreen:()=>run(leaveFullscreen),
    openFullscreen:()=>run(enterFullscreen),
    toggleFullscreen:()=>run(async()=>{
      if(!environment.fullscreen)return;
      if(await environment.isFullscreen()) await leaveFullscreen();
      else await enterFullscreen();
    }),
    async dispose(){active=false;listeners.clear();await pending;await leaveFullscreen();},
  };
}
export type LyricsPageActions=ReturnType<typeof createLyricsPageActions>;

export function combineLyricsPageService(presentation: LyricsPresentation, actions: LyricsPageActions) {
  const { getSnapshot: getActionsSnapshot, subscribe: subscribeActions, dispose: _dispose, ...controls } = actions;
  return Object.assign(presentation, controls, { getActionsSnapshot, subscribeActions });
}

export type LyricsPageService = ReturnType<typeof combineLyricsPageService>;
