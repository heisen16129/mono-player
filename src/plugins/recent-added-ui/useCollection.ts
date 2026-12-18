import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { useRecentCollection } from '../library/composables/useRecentCollection';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
export function useCollection() {
  const { tracks, statistics, error } = useRecentCollection('latest');
  return computed<WorkspaceCollectionData>(() => ({ activeCollection: 'all', activePlaylistId: null, libraryFilter: 'recentAdded',
    libraryTitle: t(readSetting('locale'), 'recentAdded'), tracks: tracks.value, statistics: statistics.value, error: error.value,
  }));
}
