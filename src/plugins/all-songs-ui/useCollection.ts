import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
import { useNavigationState } from '../navigation/useState';
import { useLibraryGroupTracks } from '../library/composables/useLibraryGroupTracks';
import { trackStatistics } from '../library/utils/search';
export function useCollection() {
  const player = usePlayerStore(), { activeFolderPath } = useNavigationState();
  const { tracks, error } = useLibraryGroupTracks(
    () => activeFolderPath.value || undefined, (library, path, query) => library.listFolderTracks(path, query),
  );
  return computed<WorkspaceCollectionData>(() => {
    const path = activeFolderPath.value;
    return { folderCollection: Boolean(path), activeCollection: 'all', activePlaylistId: null, libraryFilter: 'all',
      libraryTitle: path ? path.split(/[\\/]/).filter(Boolean).at(-1) ?? t(readSetting('locale'), 'localFolder') : t(readSetting('locale'), 'localLibrary'),
      tracks: path ? tracks.value : player.filteredTracks,
      error: path ? error.value : null,
      statistics: path
        ? trackStatistics(tracks.value)
        : player.libraryListStatistics.tracks,
    };
  });
}
