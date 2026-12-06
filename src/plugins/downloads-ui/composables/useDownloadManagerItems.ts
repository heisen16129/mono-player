import { useDownloadState } from '../../download-service/composables/useDownloadState';
import { useDownloadsService } from '../../../plugin-host/ui/context';
import { computed, watch, type MaybeRefOrGetter, toValue } from 'vue';
import type { Track } from '../../../types/music';
import { createDownloadTrack } from '../utils/downloadedTrack';

export type DownloadManagerTab = 'downloaded' | 'downloading';

export function useDownloadManagerItems(
  activeTab: MaybeRefOrGetter<DownloadManagerTab>,
) {
  const downloads = useDownloadsService();
  watch(downloads, (service, _, cleanup) => {
    if (service) cleanup(service.state.openList());
  }, { immediate: true });
  const { downloadRecordGroups } = useDownloadState(downloads);
  const visibleItems = computed(() => downloadRecordGroups.value[toValue(activeTab)]);

  const visibleTracks = computed(() => visibleItems.value.map(createDownloadTrack));

  const itemByTrackId = computed(() => new Map(
    visibleTracks.value.map((track, index) => [track.id, visibleItems.value[index]]),
  ));

  function downloadItemForTrack(track: Track) {
    return itemByTrackId.value.get(track.id) ?? null;
  }

  return {
    downloadItemForTrack,
    visibleItems,
    visibleTracks,
  };
}
