import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
import { useNavigationState } from '../navigation/useState';
import { normalizePath } from '../../utils/path';
export function useCollection() {
  const player = usePlayerStore(), { activeFolderPath } = useNavigationState();
  return computed<WorkspaceCollectionData>(() => {
    const path = activeFolderPath.value;
    const folder = path ? player.libraryStatistics.folders.find(item => normalizePath(item.path) === normalizePath(path)) : undefined;
    return { activeCollection: 'all', activePlaylistId: null, libraryFilter: 'all',
      libraryTitle: path ? folder?.title ?? t(readSetting('locale'), 'localFolder') : t(readSetting('locale'), 'localLibrary'),
      tracks: path ? folder?.filteredTracks ?? [] : player.filteredTracks,
      statistics: path ? { count: folder?.filteredCount ?? 0, totalSeconds: folder?.filteredTotalSeconds ?? 0 } : player.libraryListStatistics.tracks,
    };
  });
}
