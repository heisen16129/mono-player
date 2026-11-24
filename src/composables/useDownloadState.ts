import { ref, onScopeDispose,watch, type Ref } from 'vue';
import type {CoreDownloads} from '../../packages/plugin-contracts/src/downloads';
import type { DownloadQueueEvent } from '../../packages/plugin-contracts/src/downloads';
import type { DownloadItem, Track } from '../types/music';

// Shared backend-classified snapshots used by the download page and playback badges.
export const downloadRecordGroups = ref<{ downloaded: DownloadItem[]; downloading: DownloadItem[] }>({ downloaded: [], downloading: [] });

type DownloadQueueEventResult =
  | { status: 'downloaded'; item: DownloadItem }
  | { status: 'failed'; item: DownloadItem; error: string }
  | null;

export function useDownloadState(downloads:Readonly<Ref<CoreDownloads | undefined>>, service:()=>Promise<CoreDownloads>) {
  let disposed=false,generation=0;
  onScopeDispose(()=>{disposed=true;generation++;});
  const downloadItems = ref<DownloadItem[]>([]);
  let loadQueue: Promise<void> = Promise.resolve();
  watch(()=>downloads.value,()=>{generation++;loadQueue=Promise.resolve();},{flush:'sync'});

  const downloadedTrackKeys = ref<string[]>([]);
  const pendingDownloadTrackKeys = ref<string[]>([]);

  function getDownloadTrackKey(track: Track) {
    const sourceName = track.sourceName ?? '本地';
    const sourceId = track.sourceId ?? String(track.id);
    return `${sourceName}:${sourceId}`;
  }

  function loadDownloadItems() {
    const expected=downloads.value,epoch=generation;
    const provider=service();
    // Observe early rejection even while an older snapshot is still pending.
    void provider.catch(()=>{});
    const next = loadQueue.catch(() => {}).then(async () => {
      let current:CoreDownloads;
      try {current=await provider;} catch(error){if(disposed || epoch!==generation || downloads.value!==expected)return;throw error;}
      if(disposed || epoch!==generation || downloads.value!==current)return;
      let snapshot;
      try {snapshot=await current.snapshot();} catch(error){if(disposed || epoch!==generation || downloads.value!==current)return;throw error;}
      if(disposed || epoch!==generation || downloads.value!==current)return;
      downloadRecordGroups.value = { downloaded: snapshot.downloaded, downloading: snapshot.downloading };
      downloadItems.value = [...snapshot.downloaded, ...snapshot.downloading];
      downloadedTrackKeys.value = snapshot.downloadedKeys;
      pendingDownloadTrackKeys.value = snapshot.pendingKeys;
    });
    loadQueue = next;
    return next;
  }

  async function handleDownloadQueueEvent(event: DownloadQueueEvent): Promise<DownloadQueueEventResult> {
    const expected=downloads.value,epoch=generation;
    await loadDownloadItems();
    if(disposed || epoch!==generation || downloads.value!==expected)return null;
    const item = downloadItems.value.find((entry) => entry.id === event.taskId);
    if (!item || item.status !== event.status) return null;
    if (event.status === 'downloaded') return { status: 'downloaded', item };
    if (event.status === 'failed') return { status: 'failed', item, error: item.error ?? '下载失败' };
    return null;
  }

  function isTrackDownloaded(track: Track) {
    return downloadedTrackKeys.value.includes(getDownloadTrackKey(track));
  }

  function isTrackDownloadPending(track: Track) {
    return pendingDownloadTrackKeys.value.includes(getDownloadTrackKey(track));
  }

  return {
    downloadItems,
    downloadedTrackKeys,
    getDownloadTrackKey,
    handleDownloadQueueEvent,
    isTrackDownloaded,
    isTrackDownloadPending,
    loadDownloadItems,
    pendingDownloadTrackKeys,
  };
}
