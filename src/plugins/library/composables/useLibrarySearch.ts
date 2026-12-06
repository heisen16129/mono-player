import { computed, type Ref } from 'vue';
import type { Track } from '../../../types/music';
import { filterLibraryTracks, trackStatistics } from '../utils/search';

export function useLibrarySearch({ tracks, latestAddedTracks, recentPlayedTracks, query }: {
  tracks: Ref<Track[]>;
  latestAddedTracks: Ref<Track[]>;
  recentPlayedTracks: Ref<Track[]>;
  query: Ref<string>;
}) {
  const keyword = computed(() => query.value.trim().toLowerCase());
  const filteredTracks = computed(() => filterLibraryTracks(tracks.value, keyword.value));
  const filteredLatestAddedTracks = computed(() => filterLibraryTracks(latestAddedTracks.value, keyword.value));
  const filteredRecentPlayedTracks = computed(() => filterLibraryTracks(recentPlayedTracks.value, keyword.value));
  const libraryListTotals = computed(() => ({
    tracks: trackStatistics(tracks.value),
    latestAddedTracks: trackStatistics(latestAddedTracks.value),
    recentPlayedTracks: trackStatistics(recentPlayedTracks.value),
  }));
  const libraryListStatistics = computed(() => keyword.value ? {
    tracks: trackStatistics(filteredTracks.value),
    latestAddedTracks: trackStatistics(filteredLatestAddedTracks.value),
    recentPlayedTracks: trackStatistics(filteredRecentPlayedTracks.value),
  } : libraryListTotals.value);
  return { filteredTracks, filteredLatestAddedTracks, filteredRecentPlayedTracks, libraryListTotals, libraryListStatistics };
}
