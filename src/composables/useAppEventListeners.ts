import {listenDesktopActions,type DesktopActionHandler} from '../services/desktopActions';
import type {CoreDownloads} from '../../packages/plugin-contracts/src/downloads';
import { onBeforeUnmount,watch, type Ref } from 'vue';
import type { DownloadQueueEvent } from '../../packages/plugin-contracts/src/downloads';
import type {RustQueueSnapshot} from '../services/playerBackend';
import {usePlayerStore} from '../stores/player';

interface UseAppEventListenersOptions {
  downloads:Readonly<Ref<CoreDownloads | undefined>>;
  downloadsService:()=>Promise<CoreDownloads>;
  onDesktopLyricsAction:DesktopActionHandler;
  onDesktopLyricsReady: () => Promise<void>|void;
  onDownloadEvent: (event: DownloadQueueEvent) => void;
  onDownloadsReady:()=>Promise<void>|void;
  onRustQueueSnapshot: (snapshot: RustQueueSnapshot,restoreCurrent?:boolean) => void;
}

export function useAppEventListeners({
  downloads,
  downloadsService,
  onDesktopLyricsAction,
  onDesktopLyricsReady,
  onDownloadEvent,
  onDownloadsReady,
  onRustQueueSnapshot,
}: UseAppEventListenersOptions) {
  const player=usePlayerStore();
  let disposed=false;
  let downloadGeneration=0,downloadStarted=false;
  let desktopLyricsActionUnlisten:(()=>void)|null=null;
  let desktopStarted=false,desktopGeneration=0;
  let downloadEventUnlisten: (()=>void) | null = null;
  let rustQueueUnlisten: (()=>void) | null = null;
  let rustStarted=false,rustGeneration=0;

  async function startDownloadEventListener() {
    if(disposed || downloadEventUnlisten)return;
    downloadStarted=true;const generation=++downloadGeneration;
    const service=await downloadsService();
    const current=()=>!disposed && generation===downloadGeneration && downloads.value===service;
    if(!current())return;
    const stop=await service.onEvent(event=>{if(current())onDownloadEvent(event);});
    if(!current()){stop();return;}downloadEventUnlisten=stop;
    await onDownloadsReady();
  }

  watch(()=>downloads.value,()=>{
    downloadGeneration++;downloadEventUnlisten?.();downloadEventUnlisten=null;
    if(downloadStarted && !disposed && downloads.value)void startDownloadEventListener().catch(()=>console.warn('Download listener is unavailable'));
  },{flush:'sync'});

  async function startDesktopLyricsActionListener() {
    if(disposed || desktopLyricsActionUnlisten)return;
    desktopStarted=true;const service=player.getPlaybackService();if(!service)return;const generation=++desktopGeneration;
    const current=()=>!disposed && generation===desktopGeneration && player.getPlaybackService()===service;
    const stop=await listenDesktopActions(service,current,onDesktopLyricsAction,onDesktopLyricsReady);
    if(!current())stop();else desktopLyricsActionUnlisten=stop;
  }
  watch(()=>player.getPlaybackService(),()=>{
    desktopGeneration++;desktopLyricsActionUnlisten?.();desktopLyricsActionUnlisten=null;
    if(desktopStarted && player.getPlaybackService())void startDesktopLyricsActionListener().catch(()=>console.warn('Desktop actions listener is unavailable'));
    rustGeneration++;rustQueueUnlisten?.();rustQueueUnlisten=null;
    if(rustStarted && player.getPlaybackService())void startRustQueueEventListener().catch(()=>console.warn('Queue listener is unavailable'));
  },{flush:'sync'});

  async function startRustQueueEventListener() {
    if (disposed || rustQueueUnlisten) return;
    rustStarted=true;const service=player.getPlaybackService();if(!service)return;const generation=++rustGeneration;
    const current=()=>!disposed && generation===rustGeneration && player.getPlaybackService()===service;
    let eventRevision=0;
    const stop=await service.on('queue',snapshot=>{if(current()){eventRevision++;onRustQueueSnapshot(snapshot);}});
    if(!current()){stop();return;}rustQueueUnlisten=stop;
    const revision=eventRevision;
    try{const snapshot=await service.readQueue();if(current() && revision===eventRevision)onRustQueueSnapshot(snapshot,true);}
    catch{if(current())console.warn('Queue snapshot is unavailable');}
  }

  function stopAppEventListeners() {
    downloadGeneration++;downloadStarted=false;desktopStarted=false;desktopGeneration++;rustStarted=false;rustGeneration++;
    downloadEventUnlisten?.();
    downloadEventUnlisten = null;
    desktopLyricsActionUnlisten?.();
    desktopLyricsActionUnlisten = null;
    rustQueueUnlisten?.();
    rustQueueUnlisten = null;
  }

  onBeforeUnmount(()=>{disposed=true;stopAppEventListeners();});

  return {
    startDesktopLyricsActionListener,
    startDownloadEventListener,
    startRustQueueEventListener,
    stopAppEventListeners,
  };
}
