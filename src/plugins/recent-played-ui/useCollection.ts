import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { useRecentCollection } from '../library/composables/useRecentCollection';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
export function useCollection() {
  const { tracks, statistics, error } = useRecentCollection('recent');
  return computed<WorkspaceCollectionData>(() => ({ activeCollection: 'all', activePlaylistId: null, libraryFilter: 'recentPlayed',
    libraryTitle: t(readSetting('locale'), 'recentPlayed'), tracks: tracks.value, statistics: statistics.value, error: error.value,
  }));
}
