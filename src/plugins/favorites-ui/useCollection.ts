import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
export function useCollection() {
  const player = usePlayerStore();
  return computed<WorkspaceCollectionData>(() => ({ activeCollection: 'favorites', activePlaylistId: null, libraryFilter: 'all',
    libraryTitle: t(player.settings.locale, 'favorites'), tracks: player.favoriteTracks, statistics: player.favoriteStatistics,
  }));
}
