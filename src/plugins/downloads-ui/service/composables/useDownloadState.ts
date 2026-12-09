import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { DownloadService } from '../types';
import type { DownloadSnapshot } from '../../../../../packages/plugin-contracts/src/downloads';
import type { Track } from '../../../../types/music';

export function useDownloadState(downloads: Readonly<Ref<DownloadService | undefined>>) {
  const snapshot = shallowRef<DownloadSnapshot>({ downloaded: [], downloading: [], downloadedKeys: [], pendingKeys: [] });
  let stop: (() => void) | undefined;
  watch(downloads, service => {
    stop?.(); stop = undefined;
    if (!service) { snapshot.value = { downloaded: [], downloading: [], downloadedKeys: [], pendingKeys: [] }; return; }
    const sync = () => { snapshot.value = service.state.getSnapshot(); };
    stop = service.state.subscribe(sync); sync();
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => stop?.());
  const downloadRecordGroups = computed(() => snapshot.value);
  const downloadItems = computed(() => [...snapshot.value.downloaded, ...snapshot.value.downloading]);
  const downloadedTrackKeys = computed(() => snapshot.value.downloadedKeys);
  const pendingDownloadTrackKeys = computed(() => snapshot.value.pendingKeys);
  const getDownloadTrackKey = (track: Track) => `${track.sourceName ?? '本地'}:${track.sourceId ?? String(track.id)}`;
  return { downloadRecordGroups, downloadItems, downloadedTrackKeys, pendingDownloadTrackKeys,
    isTrackDownloaded: (track: Track) => downloadedTrackKeys.value.includes(getDownloadTrackKey(track)),
    isTrackDownloadPending: (track: Track) => pendingDownloadTrackKeys.value.includes(getDownloadTrackKey(track)) };
}
