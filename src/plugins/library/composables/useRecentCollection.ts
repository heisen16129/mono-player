import { computed } from 'vue';
import { usePageSnapshot } from '../../../plugin-host/state/usePageSnapshot';
import { usePlayerStore } from '../../../stores/player';
import { filterLibraryTracks, trackStatistics } from '../utils/search';

export function useRecentCollection(kind: 'latest' | 'recent') {
  const player = usePlayerStore();
  const library = () => {
    const service = player.getLibraryService();
    if (!service) throw new Error('Core library service is unavailable');
    return service;
  };
  const { data, error } = usePageSnapshot(
    async () => library()[kind](),
    async changed => {
      const service = library();
      if (kind === 'latest') return service.state.subscribe(changed);
      const stopRecent = await service.on('recentChanged', changed);
      try {
        const stopLibrary = service.state.subscribe(changed);
        return () => { stopLibrary(); stopRecent(); };
      } catch (error) {
        stopRecent();
        throw error;
      }
    },
  );
  const tracks = computed(() => filterLibraryTracks(data.value ?? [], player.query.trim().toLowerCase()));
  const statistics = computed(() => trackStatistics(tracks.value));
  return { tracks, statistics, error };
}
