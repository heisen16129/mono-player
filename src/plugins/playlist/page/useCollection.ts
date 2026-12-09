import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { t } from '../../ui-language/i18n';
import type { WorkspaceCollectionData } from '../../workspace-view/page';
import { useNavigationState } from '../../navigation/useState';
export function useCollection() {
  const player = usePlayerStore(), { activePlaylistId } = useNavigationState();
  return computed<WorkspaceCollectionData>(() => {
    const playlist = player.playlists.find(item => item.id === activePlaylistId.value);
    return { activeCollection: 'all', activePlaylistId: activePlaylistId.value, libraryFilter: 'all',
      libraryTitle: playlist?.name ?? t(readSetting('locale'), 'localLibrary'), tracks: playlist?.tracks ?? [],
      statistics: playlist?.statistics ?? { count: 0, totalSeconds: 0 },
    };
  });
}
