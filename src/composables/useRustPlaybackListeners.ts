import { onBeforeUnmount, onMounted,watch } from 'vue';
import {
  type RustOutputDeviceFallbackEvent,
  type RustPlaybackAdvancedEvent,
  type RustPlayerState,
  type RustQueueSnapshot,
} from '../services/playerBackend';
import {usePlayerStore} from '../stores/player';

interface RustPlaybackListenersOptions {
  onAdvanced: (event: RustPlaybackAdvancedEvent) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onOutputDeviceFallback: (event: RustOutputDeviceFallbackEvent) => void;
  onQueue: (snapshot: RustQueueSnapshot) => void;
  onState: (state: RustPlayerState) => void;
}

export function useRustPlaybackListeners({
  onAdvanced,
  onEnded,
  onError,
  onOutputDeviceFallback,
  onQueue,
  onState,
}: RustPlaybackListenersOptions) {
  const player=usePlayerStore();
  const unlisteners:Array<()=>void>=[];
  let disposed=false,mounted=false,generation=0;
  function clear(){for(const stop of unlisteners.splice(0))stop();}
  async function subscribe(){
    const service=player.getPlaybackService(),epoch=generation;
    if(!mounted || disposed || !service)return;
    const current=()=>!disposed && epoch===generation && player.getPlaybackService()===service;
    const add=(stop:()=>void)=>{if(!current()){stop();return false;}unlisteners.push(stop);return true;};
    let queueRevision=0,stateRevision=0;
    try{
      if(!add(await service.on('advanced',value=>{if(current())onAdvanced(value);})))return;
      if(!add(await service.on('state',value=>{if(current()){stateRevision++;onState(value);}})))return;
      if(!add(await service.on('queue',value=>{if(current()){queueRevision++;onQueue(value);}})))return;
      if(!add(await service.on('outputDeviceFallback',value=>{if(current())onOutputDeviceFallback(value);})))return;
      if(!add(await service.on('error',value=>{if(current())onError(value);})))return;
      if(!add(await service.on('ended',()=>{if(current())onEnded();})))return;
      const version=queueRevision,stateVersion=stateRevision;
      const [snapshot,state]=await Promise.allSettled([service.readQueue(),service.readState()]);
      if(!current())return;
      if(snapshot.status==='fulfilled' && version===queueRevision)onQueue(snapshot.value);
      if(state.status==='fulfilled' && stateVersion===stateRevision)onState(state.value);
      if(snapshot.status==='rejected' || state.status==='rejected')console.warn('Playback snapshot is unavailable');
    }catch{if(current()){clear();console.warn('Playback listeners are unavailable');}}
  }
  watch(()=>player.getPlaybackService(),()=>{
    generation++;clear();if(mounted && !disposed)void subscribe();
  },{flush:'sync'});
  onMounted(()=>{mounted=true;return subscribe();});
  onBeforeUnmount(()=>{disposed=true;generation++;clear();});
}
