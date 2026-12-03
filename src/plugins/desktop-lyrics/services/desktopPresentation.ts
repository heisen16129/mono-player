import type {CorePlayback} from '../../../../packages/plugin-contracts/src/playback';
import type {DesktopPresentationContent,DesktopPresentationReader} from '../../../../packages/plugin-contracts/src/desktop-presentation';
import type {DesktopLyricsState} from './desktopLyrics';

export function createDesktopPresentationPublisher(service:()=>CorePlayback|undefined){
 let active=true,content:DesktopPresentationContent|undefined,revision=0,clock={currentTime:0,isPlaying:false},dirty=false,pending:Promise<void>|undefined;
 let owner:CorePlayback|undefined,version:string|undefined,published=0,sequence=0;
 const drain=():Promise<void>=>{
  dirty=true;if(pending)return pending;
  pending=Promise.resolve().then(async()=>{
   while(active && dirty && content){
    dirty=false;const current=service();if(!current)return;
    if(owner!==current){owner=current;version=undefined;published=0;sequence=0;}
    const live=()=>active && service()===current;
    if(published!==revision || !version){
     const next=revision,result=await current.setDesktopContent(content);if(!live())return;
     version=result.version;published=next;if(next!==revision){dirty=true;continue;}
    }
    await current.setDesktopClock({version,sequence:++sequence,...clock});if(!live())return;
   }
  }).catch(()=>{if(active)console.warn('Desktop presentation publication failed');}).finally(()=>{pending=undefined;if(active && dirty)void drain();});
  return pending;
 };
 return {
  content(value:DesktopPresentationContent,position={currentTime:0,isPlaying:false}){content=value;clock=position;revision++;return drain();},
  clock(value:{currentTime:number;isPlaying:boolean}){clock=value;return drain();},
  refresh:drain,
  stop(){active=false;dirty=false;content=undefined;},
 };
}

export function startDesktopPresentationReader(service:DesktopPresentationReader,apply:(state:DesktopLyricsState)=>void){
 let active=true,version:string|undefined,content:DesktopPresentationContent|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 const empty=():DesktopLyricsState=>({track:null,lyricContent:null,lyricFormat:null,lyricColor:'#ff2c69',currentTime:0,isPlaying:false});
 const read=async()=>{
  if(!active)return;
  try{
   const snapshot=await service.read(version);if(!active)return;
   if(!snapshot){version=undefined;content=undefined;apply(empty());return;}
   if(snapshot.content)content=snapshot.content;
   if(snapshot.version!==version && !snapshot.content){version=undefined;content=undefined;apply(empty());return;}
   version=snapshot.version;
   if(content)apply({...content,currentTime:snapshot.clock?.currentTime??0,isPlaying:snapshot.clock?.isPlaying??false});
  }catch{if(active){version=undefined;content=undefined;apply(empty());}}
  finally{if(active)timer=setTimeout(()=>{void read();},100);}
 };
 void read();return ()=>{active=false;clearTimeout(timer);};
}
