import { computed, ref, type ComputedRef } from 'vue';
import { useArtworkResource } from './useArtworkResource';

export function useLyricsCover(options: {
  activeArtwork: ComputedRef<string | null | undefined>;
  coverVersion: ComputedRef<number | null | undefined>;
  trackId?: ComputedRef<number | undefined>;
}) {
  const artwork = ref<string | null | undefined>(options.activeArtwork.value);
  const resource = useArtworkResource(() => artwork.value, () => options.coverVersion.value, () => options.trackId?.value);
  const coverUrl = resource.url;
  const displayCoverUrl = computed(() => coverUrl.value);
  const backgroundCoverUrl = computed(() => coverUrl.value);

  function clearCoverState() {
    artwork.value = null;
  }

  function setArtworkCover(artwork: string) {
    prepareTrackCover(artwork);
  }

  function prepareTrackCover(value: string | null | undefined = options.activeArtwork.value) {
    artwork.value = value;
  }

  function clearLyricsCoverCache() {
    artwork.value = null;
  }

  function handleCoverError() {
    resource.fail();
  }

  return {
    backgroundCoverUrl,
    clearCoverState,
    clearLyricsCoverCache,
    displayCoverUrl,
    handleCoverError,
    prepareTrackCover,
    setArtworkCover,
  };
}
