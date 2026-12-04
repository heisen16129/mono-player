import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
export function useCollection() {
  const player = usePlayerStore();
  return computed<WorkspaceCollectionData>(() => ({ activeCollection: 'all', activePlaylistId: null, libraryFilter: 'recentAdded',
    libraryTitle: t(readSetting('locale'), 'recentAdded'), tracks: player.filteredLatestAddedTracks, statistics: player.libraryListStatistics.latestAddedTracks,
  }));
}
