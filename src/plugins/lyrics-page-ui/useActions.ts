import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { usePluginService } from '../remote-client/useService';
import type {} from './actions';
export function useLyricsPageActions(){
  const service=usePluginService('mono.lyrics-page-ui.actions');
  const snapshot=shallowRef({isFullscreen:false,syncOpen:false,timeOffset:0});
  watch(service,(current,_previous,cleanup)=>{const sync=()=>{snapshot.value=current?.getSnapshot()??{isFullscreen:false,syncOpen:false,timeOffset:0};};if(current)cleanup(current.subscribe(sync));sync();},{immediate:true,flush:'sync'});
  if(typeof document!=='undefined'){
    const refresh=()=>{void service.value?.refreshFullscreen().catch(console.warn);};document.addEventListener('fullscreenchange',refresh);onScopeDispose(()=>document.removeEventListener('fullscreenchange',refresh));
  }
  return {service,isFullscreen:computed(()=>snapshot.value.isFullscreen),isLyricSyncOpen:computed({get:()=>snapshot.value.syncOpen,set:value=>service.value?.setSyncOpen(value)}),lyricTimeOffset:computed({get:()=>snapshot.value.timeOffset,set:value=>service.value?.setTimeOffset(value)}),
    closeFullscreenIfNeeded:async()=>{await service.value?.closeFullscreen();},toggleLyricsFullscreen:async()=>{await service.value?.toggleFullscreen();},updateFullscreenState:async()=>{await service.value?.refreshFullscreen();},
    openLyricSyncControls:()=>service.value?.setSyncOpen(true),closeLyricSyncControls:()=>service.value?.setSyncOpen(false),shiftLyricTiming:(delta:number)=>service.value?.shiftTiming(delta),
  };
}
