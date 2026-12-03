import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type {CoreLibrary,LibrarySearchResult} from '../../../../packages/plugin-contracts/src/library';
import type { Track } from '../../../types/music';
import { getErrorMessage } from '../../../utils/error';

export function useLibrarySearch({ library,tracks, latestAddedTracks, recentPlayedTracks, query, error }: {
  library:Readonly<Ref<CoreLibrary | undefined>>;
  tracks: Ref<Track[]>;
  latestAddedTracks: Ref<Track[]>;
  recentPlayedTracks: Ref<Track[]>;
  query: Ref<string>;
  error: Ref<string | null>;
}) {
  const emptyStatistics = () => ({ tracks: { count: 0, totalSeconds: 0 }, latestAddedTracks: { count: 0, totalSeconds: 0 }, recentPlayedTracks: { count: 0, totalSeconds: 0 } });
  const result = shallowRef<LibrarySearchResult>({ statistics: emptyStatistics(), totals: emptyStatistics(), tracks: [], latestAddedTracks: [], recentPlayedTracks: [] });
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function refreshLibrarySearch(requestRevision = ++revision) {
    clearTimeout(timer);
    const service = library.value;
    if (!service) return;
    try {
      const next = await service.search(query.value);
      if (requestRevision === revision && library.value === service) result.value = next;
    } catch (err) {
      if (requestRevision === revision && library.value === service) error.value = getErrorMessage(err);
    }
  }

  watch(
    () => [library.value,tracks.value, latestAddedTracks.value, recentPlayedTracks.value, query.value],
    () => {
      const requestRevision = ++revision;
      clearTimeout(timer);
      if (!library.value) return;
      timer = setTimeout(() => refreshLibrarySearch(requestRevision), 100);
    },
    { immediate: true, deep: true },
  );
  onScopeDispose(() => { ++revision; clearTimeout(timer); });
  return {
    refreshLibrarySearch,
    libraryListStatistics: computed(() => result.value.statistics),
    libraryListTotals: computed(() => result.value.totals),
    filteredTracks: computed(() => result.value.tracks),
    filteredLatestAddedTracks: computed(() => result.value.latestAddedTracks),
    filteredRecentPlayedTracks: computed(() => result.value.recentPlayedTracks),
  };
}
