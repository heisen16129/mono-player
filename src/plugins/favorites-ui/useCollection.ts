import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import { usePageSnapshot } from '../../plugin-host/state/usePageSnapshot';
import type {} from '../favorite-service';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
export function useCollection() {
  const service = usePluginContext()['mono.favorite'];
  const { data, error } = usePageSnapshot(service.favorites, service.onChanged);
  return computed<WorkspaceCollectionData>(() => ({ activeCollection: 'favorites', activePlaylistId: null, libraryFilter: 'all',
    libraryTitle: t(readSetting('locale'), 'favorites'), tracks: data.value?.items.map(item => item.track) ?? [],
    statistics: data.value?.statistics ?? { count: 0, totalSeconds: 0 }, error: error.value,
  }));
}
