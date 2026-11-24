import {onScopeDispose,type Ref} from 'vue';
import type {CoreDownloads} from '../../packages/plugin-contracts/src/downloads';
import type {DownloadRequest} from '../../packages/plugin-contracts/src/downloads';
import { useDownloadState } from './useDownloadState';
import type {DownloadQueueEvent} from '../../packages/plugin-contracts/src/downloads';
import { usePlayerStore } from '../stores/player';
import type { DownloadItem, Track, TrackLyrics } from '../types/music';
import { getErrorMessage } from '../utils/error';

interface UseDownloadControllerOptions {
  downloads:Readonly<Ref<CoreDownloads | undefined>>;
  downloadsService:()=>Promise<CoreDownloads>;
  closeContextMenus: () => void;
  showToast: (message: string, variant?: 'success' | 'error') => void;
}

export interface DownloadTrackOptions {
  preferredQuality?: string | null;
  lyricFormat?: string | null;
  trackLyrics?: TrackLyrics | null;
}

export function useDownloadController({ downloads, downloadsService, closeContextMenus, showToast }: UseDownloadControllerOptions) {
  const player = usePlayerStore();
  let disposed=false;
  onScopeDispose(()=>{disposed=true;});
  const {
    downloadItems,
    downloadedTrackKeys,
    getDownloadTrackKey,
    handleDownloadQueueEvent: applyDownloadQueueEvent,
    isTrackDownloaded,
    isTrackDownloadPending,
    loadDownloadItems,
    pendingDownloadTrackKeys,
  } = useDownloadState(downloads,downloadsService);

  async function handleDownloadQueueEvent(event: DownloadQueueEvent) {
    const result = await applyDownloadQueueEvent(event);
    if (result?.status === 'downloaded') {
      showToast(`下载完成：${result.item.title}`, 'success');
    }
    if (result?.status === 'failed') {
      showToast(`${result.item.title} 下载失败：${result.error}`);
    }
  }

  const deleteDownloadedItem = (item: DownloadItem) => applyServiceAction(item, 'deleteFiles', '删除本地下载');
  const clearDownloadedItemRecord = (item: DownloadItem) => applyServiceAction(item, 'clearRecord', '清除下载记录');

  async function openDownloadedItemFolder(item: DownloadItem) {
    const expected=downloads.value;
    let service:CoreDownloads | undefined;
    try {
      service=await downloadsService();
      if(disposed || downloads.value!==service)return;
      await service.reveal(item.id);
    } catch (error) {
      if(disposed || downloads.value!==(service ?? expected))return;
      player.error = getErrorMessage(error);
      showToast(player.error);
    }
  }

  async function applyServiceAction(item:DownloadItem,method:'pause'|'clearRecord'|'resume'|'retry'|'deleteFiles',label:string) {
    const expected=downloads.value;
    let service:CoreDownloads | undefined;
    try {
      service=await downloadsService();
      if(disposed || downloads.value!==service)return;
      await service[method](item.id);
      if(disposed || downloads.value!==service)return;
      await loadDownloadItems();
      if(!disposed && downloads.value===service)showToast(`已${label}：${item.title}`,'success');
    } catch(error) {
      if(!disposed && downloads.value===(service ?? expected))showToast(`${label}失败：${getErrorMessage(error)}`);
    }
  }
  const pauseDownloadItem = (item:DownloadItem) => applyServiceAction(item,'pause','暂停');
  const retryDownloadItem = (item: DownloadItem) => applyServiceAction(item, 'retry', '重试下载');
  const resumeDownloadItem = (item: DownloadItem) => applyServiceAction(item, 'resume', '继续下载');

  async function downloadTrack(track: Track, options: DownloadTrackOptions = {}) {
    closeContextMenus();
    const itemId = getDownloadTrackKey(track);
    if (downloadedTrackKeys.value.includes(itemId) || pendingDownloadTrackKeys.value.includes(itemId)) {
      showToast(`已在下载列表中：${track.title}`);
      return;
    }
    const expected=downloads.value;
    let service:CoreDownloads|undefined;
    try {
      service=await downloadsService();
      if(disposed || downloads.value!==service)return;
      const request: DownloadRequest = {
        downloadDir: player.settings.downloadDir,
        preferredQuality: options.preferredQuality ?? null,
        qualityFallback: player.settings.qualityFallback,
        lyricFormat: options.lyricFormat ?? null,
        trackLyrics: options.trackLyrics ?? null,
        track,
      };
      await service.enqueue(request);
      if(disposed || downloads.value!==service)return;
      await loadDownloadItems();
      if(disposed || downloads.value!==service)return;
      showToast(`已添加到下载队列：${track.title}`, 'success');
    } catch (error) {
      if(disposed || downloads.value!==(service ?? expected))return;
      showToast(`${track.title} 下载失败：${getErrorMessage(error)}`);
    }
  }

  return {
    clearDownloadedItemRecord,
    deleteDownloadedItem,
    downloadItems,
    downloadedTrackKeys,
    downloadTrack,
    handleDownloadQueueEvent,
    isTrackDownloaded,
    isTrackDownloadPending,
    loadDownloadItems,
    openDownloadedItemFolder,
    pauseDownloadItem,
    pendingDownloadTrackKeys,
    resumeDownloadItem,
    retryDownloadItem,
  };
}
