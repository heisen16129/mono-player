import { isSubmittingDownload } from './pending';
import { computed, type Ref } from 'vue';
import type { Track } from '../../types/music';
import { usePluginService } from '../remote-client/useService';
import { useDownloadState } from './composables/useDownloadState';
import { useSourceCatalog } from '../sources/useCatalog';
import { findPluginTrackForQueueTrack } from '../playback/utils/onlineTrack';
import type {} from './index';
import type {} from '../sources';

export function useDownloadTrackState(track: Readonly<Ref<Track | null>>) {
  const downloads = useDownloadState(usePluginService('mono.downloads'));
  const { hasMusicSourcePlugin } = useSourceCatalog(usePluginService('mono.sources'));
  return {
    visible: computed(() => Boolean(hasMusicSourcePlugin.value && track.value && findPluginTrackForQueueTrack(track.value, { searchResults: [] }))),
    isDownloaded: computed(() => Boolean(track.value && downloads.isTrackDownloaded(track.value))),
    isDownloading: computed(() => Boolean(track.value && (isSubmittingDownload(track.value) || downloads.isTrackDownloadPending(track.value)))),
  };
}
