import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { usePluginService } from '../remote-client/useService';
import { initialLyricsPageActions } from './actions';
export function useLyricsPageActions(){
  const service=usePluginService('mono.lyrics-page-ui.presentation');
  const snapshot=shallowRef(initialLyricsPageActions);
  watch(service,(current,_previous,cleanup)=>{const sync=()=>{snapshot.value=current?.getActionsSnapshot()??initialLyricsPageActions;};if(current)cleanup(current.subscribeActions(sync));sync();},{immediate:true,flush:'sync'});
  if(typeof document!=='undefined'){
    const refresh=()=>{void service.value?.refreshFullscreen().catch(console.warn);};document.addEventListener('fullscreenchange',refresh);onScopeDispose(()=>document.removeEventListener('fullscreenchange',refresh));
  }
  return {service,
    wallpaperAvailable: computed(() => snapshot.value.wallpaperAvailable),
    wallpaperInteractive: computed(() => snapshot.value.wallpaperInteractive),
    toggleWallpaperInteraction: () => service.value?.toggleWallpaperInteraction(),
    isFullscreen:computed(()=>snapshot.value.isFullscreen),isLyricSyncOpen:computed({get:()=>snapshot.value.syncOpen,set:value=>service.value?.setSyncOpen(value)}),lyricTimeOffset:computed({get:()=>snapshot.value.timeOffset,set:value=>service.value?.setTimeOffset(value)}),
    closeFullscreenIfNeeded:async()=>{await service.value?.closeFullscreen();},toggleLyricsFullscreen:async()=>{await service.value?.toggleFullscreen();},updateFullscreenState:async()=>{await service.value?.refreshFullscreen();},
    openLyricSyncControls:()=>service.value?.setSyncOpen(true),closeLyricSyncControls:()=>service.value?.setSyncOpen(false),shiftLyricTiming:(delta:number)=>service.value?.shiftTiming(delta),
  };
}
