export interface LyricsBackgroundOptions { blur?:boolean; wallLyrics?:boolean }
export interface LyricsPageOpenOptions extends LyricsBackgroundOptions { showLyrics?:boolean; moveBackground?:boolean; owner?:symbol }
export interface LyricsPageLayerService {
  getSnapshot():LyricsBackgroundOptions|undefined;
  subscribe(listener:()=>void):()=>void;
  open(options?:LyricsPageOpenOptions):void;
  closeBackground(owner:symbol):void;
}
export function createLyricsPageLayerService(openFull:(moveBackground:boolean)=>void):LyricsPageLayerService {
  let owner:symbol|undefined, snapshot:LyricsBackgroundOptions|undefined;
  const listeners=new Set<()=>void>();
  const publish=(next?:LyricsBackgroundOptions)=>{
    if (snapshot?.blur===next?.blur && snapshot?.wallLyrics===next?.wallLyrics) return;
    snapshot=next;
    for (const listener of [...listeners]) listener();
  };
  return {
    getSnapshot:()=>snapshot,
    subscribe(listener) { listeners.add(listener); return ()=>{listeners.delete(listener);}; },
    open({showLyrics=true,moveBackground=true,owner:key,blur=false,wallLyrics=false}={}) {
      if (showLyrics) { openFull(moveBackground); return; }
      if (!key) throw new Error('Background mode requires an owner');
      owner=key;
      publish({blur,wallLyrics});
    },
    closeBackground(key) {
      if (owner!==key) return;
      owner=undefined;
      publish();
    },
  };
}
