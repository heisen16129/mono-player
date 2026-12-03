import { computed, onMounted, onScopeDispose, ref,watch } from 'vue';
import { useFileSelection } from '../../storage-files/vue';
import type {PlaybackCacheStatus} from '../../../../packages/plugin-contracts/src/playback';
import {usePlayerStore} from '../../../stores/player';

interface UseAudioCacheSettingsOptions {
  setAudioCacheDir: (cacheDir: string) => void;
  notify?: (message: string, variant: 'success') => void;
}

export function useAudioCacheSettings({ setAudioCacheDir, notify }: UseAudioCacheSettingsOptions) {
  const { selectFolders } = useFileSelection();
  const player=usePlayerStore();
  let disposed = false;
  let refreshRevision=0, directoryRevision=0;
  let unlisten: (() => void) | undefined;
  let mounted=false,generation=0;
  async function subscribe(){
    if(disposed)return;
    const service=player.getPlaybackService(),epoch=++generation;if(!service)return;
    const current=()=>!disposed && epoch===generation && player.getPlaybackService()===service;
    const stop=await service.on('cacheChanged',()=>{if(current())void refreshCacheStatus().catch(()=>console.warn('Cache status is unavailable'));});
    if(!current())stop();else unlisten=stop;
  }
  const start=()=>subscribe().catch(()=>{if(!disposed)console.warn('Cache listener is unavailable');});
  onMounted(()=>{mounted=true;return start();});
  watch(()=>player.getPlaybackService(),()=>{
    generation++;refreshRevision++;directoryRevision++;unlisten?.();unlisten=undefined;
    if(mounted && !disposed)void start().then(()=>{if(player.getPlaybackService())return refreshCacheStatus();}).catch(()=>console.warn('Cache status is unavailable'));
  },{flush:'sync'});
  onScopeDispose(()=>{disposed=true;generation++;unlisten?.();});

  const cacheStatus = ref<PlaybackCacheStatus>({ files: 0, bytes: 0, path: '', directories: [] });
  const cacheUsedLabel = computed(() => `${(cacheStatus.value.bytes / 1024 / 1024).toFixed(1)} MB`);

  async function chooseAudioCacheDir() {
    if(disposed)return;
    const revision=++directoryRevision;
    const selected = (await selectFolders({
      multiple: false,
      title: '选择音频临时缓存目录',
    }))?.[0];

    if (!disposed && revision===directoryRevision && typeof selected === 'string') {
      setAudioCacheDir(selected);
    }
  }

  async function clearAudioCache() {
    if(disposed)return;
    const service=player.requirePlayback();
    const current=()=>!disposed && player.getPlaybackService()===service;
    let result;
    try {result=await service.clearCache();}catch(error){if(current())throw error;return;}
    if(!current())return;
    await refreshCacheStatus();
    if(!current())return;
    notify?.(`已清理 ${result.removedFiles} 个文件，释放 ${(result.removedBytes / 1024 / 1024).toFixed(1)} MB`, 'success');
  }

  async function useDefaultCacheDir() {
    await selectCacheDirectory('defaultCacheDir');
  }

  async function useSystemTempCacheDir() {
    await selectCacheDirectory('systemTempCacheDir');
  }

  async function selectCacheDirectory(method:'defaultCacheDir' | 'systemTempCacheDir') {
    if(disposed)return;
    const service=player.requirePlayback(), revision=++directoryRevision;
    const current=()=>!disposed && revision===directoryRevision && player.getPlaybackService()===service;
    try {const directory=await service[method]();if(current())setAudioCacheDir(directory);}
    catch(error){if(current())throw error;}
  }

  async function refreshCacheStatus() {
    if(disposed)return;
    const service=player.requirePlayback(), revision=++refreshRevision;
    const current=()=>!disposed && revision===refreshRevision && player.getPlaybackService()===service;
    try {const status=await service.cacheStatus();if(current())cacheStatus.value=status;}
    catch(error){if(current())throw error;}
  }

  return {
    cacheStatus,
    cacheUsedLabel,
    chooseAudioCacheDir,
    useDefaultCacheDir,
    useSystemTempCacheDir,
    clearAudioCache,
    refreshCacheStatus,
  };
}
