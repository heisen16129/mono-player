import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { computed, watch } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
import { usePageSnapshot } from '../../../plugin-host/state/usePageSnapshot';
import type {} from '../service';
import { t } from '../../ui-language/i18n';
import type { WorkspaceCollectionData } from '../../workspace-view/page';
import { useNavigationState } from '../../navigation/useState';
export function useCollection() {
  const { activePlaylistId } = useNavigationState();
  const service = usePluginContext()['mono.playlist'];
  const { data, error, refresh } = usePageSnapshot(
    () => activePlaylistId.value ? service.playlist(activePlaylistId.value) : Promise.resolve(null),
    service.onChanged,
  );
  watch(activePlaylistId, id => { if (id) void refresh(); });
  return computed<WorkspaceCollectionData>(() => {
    const playlist = data.value?.id === activePlaylistId.value ? data.value : null;
    return { activeCollection: 'all', activePlaylistId: activePlaylistId.value, libraryFilter: 'all',
      libraryTitle: playlist?.name ?? t(readSetting('locale'), 'localLibrary'), tracks: playlist?.tracks ?? [],
      statistics: playlist?.statistics ?? { count: 0, totalSeconds: 0 },
      error: error.value, playlistCover: playlist?.cover,
    };
  });
}
