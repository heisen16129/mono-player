import { computed, type Ref } from 'vue';
import type { LibraryCoverReference } from '../../../../packages/plugin-contracts/src/library';
import { useArtworkResource } from '../../../composables/useArtworkResource';

export function useFolderCoverUrls(tracks: Ref<LibraryCoverReference[]>, enabled: () => boolean = () => true, preferOriginal: () => boolean = () => false) {
  const candidates = computed(() => tracks.value.slice(0, 4));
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
