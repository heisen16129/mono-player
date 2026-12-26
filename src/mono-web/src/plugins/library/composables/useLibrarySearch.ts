import { computed, type Ref } from 'vue';
import type { Track } from '../../../types/music';
import { filterLibraryTracks, trackStatistics } from '../utils/search';

export function useLibrarySearch({ tracks, query }: { tracks: Ref<Track[]>; query: Ref<string> }) {
  const filteredTracks = computed(() => filterLibraryTracks(tracks.value, query.value.trim().toLowerCase()));
  const libraryListStatistics = computed(() => ({ tracks: trackStatistics(filteredTracks.value) }));
  return { filteredTracks, libraryListStatistics };
}
