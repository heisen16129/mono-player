import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import { usePageSnapshot } from '../../plugin-host/state/usePageSnapshot';
import type {} from '../favorite-service';
import { t } from '../ui-language/i18n';
import type { WorkspaceCollectionData } from '../workspace-view/page';
import { usePlayerStore } from '../../stores/player';
import { filterLibraryTracks, trackStatistics } from '../library/utils/search';

export function useCollection() {
  const player = usePlayerStore();
  const service = usePluginContext()['mono.favorite'];
  const { data, error } = usePageSnapshot(service.favorites, service.onChanged);
  const tracks = computed(() => data.value?.items.map(item => item.track) ?? []);
  return computed<WorkspaceCollectionData>(() => {
    const filtered = filterLibraryTracks(tracks.value, player.query.trim().toLowerCase());
    return { activeCollection: 'favorites', activePlaylistId: null, libraryFilter: 'all',
      libraryTitle: t(readSetting('locale'), 'favorites'), tracks: filtered,
      statistics: trackStatistics(filtered), error: error.value,
    };
  });
}
