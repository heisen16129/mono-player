import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { computed, watch } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
import { usePageSnapshot } from '../../../plugin-host/state/usePageSnapshot';
import type {} from '../service';
import { t } from '../../ui-language/i18n';
import type { WorkspaceCollectionData } from '../../workspace-view/page';
import { useNavigationState } from '../../navigation/useState';
import { usePlayerStore } from '../../../stores/player';
import { filterLibraryTracks, trackStatistics } from '../../library/utils/search';

export function useCollection() {
  const player = usePlayerStore();
  const { activePlaylistId } = useNavigationState();
  const service = usePluginContext()['mono.playlist'];
  const { data, error, refresh } = usePageSnapshot(
    () => activePlaylistId.value ? service.playlist(activePlaylistId.value) : Promise.resolve(null),
    service.onChanged,
  );
  watch(activePlaylistId, id => { if (id) void refresh(); });
  return computed<WorkspaceCollectionData>(() => {
    const playlist = data.value?.id === activePlaylistId.value ? data.value : null;
    const tracks = filterLibraryTracks(playlist?.tracks ?? [], player.query.trim().toLowerCase());
    return { activeCollection: 'all', activePlaylistId: activePlaylistId.value, libraryFilter: 'all',
      libraryTitle: playlist?.name ?? t(readSetting('locale'), 'localLibrary'), tracks,
      statistics: trackStatistics(tracks),
      error: error.value, playlistCover: playlist?.cover,
    };
  });
}
