import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
import { useNavigationState } from '../navigation/useState';
import { normalizePath } from '../../utils/path';
import { useLibraryGroupTracks } from '../library/composables/useLibraryGroupTracks';
import { trackStatistics } from '../library/utils/search';
export function useCollection() {
  const player = usePlayerStore(), { activeFolderPath } = useNavigationState();
  const { tracks, error } = useLibraryGroupTracks(
    () => activeFolderPath.value || undefined, (library, path, query) => library.listFolderTracks(path, query),
  );
  return computed<WorkspaceCollectionData>(() => {
    const path = activeFolderPath.value;
    const folder = path ? player.libraryStatistics.folders.find(item => normalizePath(item.path) === normalizePath(path)) : undefined;
    return { folderCollection: Boolean(path), activeCollection: 'all', activePlaylistId: null, libraryFilter: 'all',
      libraryTitle: path ? folder?.title ?? t(readSetting('locale'), 'localFolder') : t(readSetting('locale'), 'localLibrary'),
      tracks: path ? tracks.value : player.filteredTracks,
      error: path ? error.value : null,
      statistics: path
        ? (!player.query.trim() && folder
          ? { count: folder.count, totalSeconds: folder.totalSeconds }
          : trackStatistics(tracks.value))
        : player.libraryListStatistics.tracks,
    };
  });
}
