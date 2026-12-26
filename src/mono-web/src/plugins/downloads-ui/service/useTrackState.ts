import { isSubmittingDownload } from './pending';
import { computed, watchEffect, type Ref } from 'vue';
import type { Track } from '../../../types/music';
import { usePluginService } from '../../remote-client/useService';
import { downloadTrackKey } from './utils/trackKey';
import { useSourceCatalog } from '../../sources/useCatalog';
import { findPluginTrackForQueueTrack } from '../../playback/utils/onlineTrack';
import type {} from './index';
import type {} from '../../sources';

export function useDownloadTrackState(track: Readonly<Ref<Track | null>>) {
  const downloads = usePluginService('mono.downloads');
  const { hasMusicSourcePlugin } = useSourceCatalog(usePluginService('mono.sources'));
  const visible = computed(() => Boolean(hasMusicSourcePlugin.value && track.value && findPluginTrackForQueueTrack(track.value, { searchResults: [] })));
  const key = computed(() => track.value ? downloadTrackKey(track.value) : '');
  const status = computed(() => downloads.value?.state.status(key.value));
  watchEffect(() => { if (visible.value) downloads.value?.state.watchStatus(key.value); });
  return {
    visible,
    isDownloaded: computed(() => status.value === 'downloaded'),
    isDownloading: computed(() => Boolean(track.value && (isSubmittingDownload(track.value) || ['queued', 'resolving', 'downloading', 'paused'].includes(status.value ?? '')))),
  };
}
