import { computed, type Ref } from 'vue';
import type { Track } from '../../../types/music';
import { useArtworkResource } from '../../../composables/useArtworkResource';

function coverCandidates(tracks: Track[]) {
  return tracks.length >= 4
    ? tracks.slice(0, 4)
    : tracks.filter((track) => track.path).slice(0, 4);
}

export function useFolderCoverUrls(tracks: Ref<Track[]>, enabled: () => boolean = () => true, preferOriginal: () => boolean = () => false) {
  const candidates = computed(() => coverCandidates(tracks.value));
  const resources = [0,1,2,3].map(index => useArtworkResource(() => candidates.value[index]?.artwork, () => candidates.value[index]?.coverVersion, () => candidates.value[index]?.id, enabled, () => preferOriginal() && tracks.value.length < 4));
  const shouldUseGrid = computed(() => tracks.value.length >= 4);
  const visibleCovers = computed(() => {
    const covers = resources.map(resource => resource.url.value || null);
    return shouldUseGrid.value
      ? covers.slice(0, 4)
      : covers.filter((url): url is string => Boolean(url)).slice(0, 1);
  });

  function handleCoverError(index: number) {
    const selected = shouldUseGrid.value ? index : resources.findIndex(resource => resource.url.value);
    resources[selected]?.fail();
  }

  return {
    handleCoverError,
    shouldUseGrid,
    visibleCovers,
  };
}
