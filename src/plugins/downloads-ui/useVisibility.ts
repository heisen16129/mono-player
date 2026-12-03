import { computed } from 'vue';
import { useSourceCatalog } from '../sources/useCatalog';
import { useDownloadState } from '../download-service/composables/useDownloadState';
import { usePluginService } from '../remote-client/useService';
import type {} from '../sources';
import type {} from '../download-service';

export function useDownloadVisibility() {
  const { hasNativeSources } = useSourceCatalog(usePluginService('mono.sources'));
  const { downloadItems } = useDownloadState(usePluginService('mono.downloads'));
  return computed(() => hasNativeSources.value || downloadItems.value.length > 0);
}
