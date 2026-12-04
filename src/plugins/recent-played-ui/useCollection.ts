import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
export function useCollection() {
  const player = usePlayerStore();
  return computed<WorkspaceCollectionData>(() => ({ activeCollection: 'all', activePlaylistId: null, libraryFilter: 'recentPlayed',
    libraryTitle: t(readSetting('locale'), 'recentPlayed'), tracks: player.filteredRecentPlayedTracks, statistics: player.libraryListStatistics.recentPlayedTracks,
  }));
}
