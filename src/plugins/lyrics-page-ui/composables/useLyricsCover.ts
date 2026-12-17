import type { ComputedRef } from 'vue';
import { useArtworkResource } from '../../../composables/useArtworkResource';
import { decodeArtwork } from '../../track-cover/services/decodeArtwork';

export function useLyricsCover(options: {
  activeArtwork: ComputedRef<string | null | undefined>;
  coverVersion: ComputedRef<number | null | undefined>;
  trackId?: ComputedRef<number | undefined>;
}) {
  const resource = useArtworkResource(() => options.activeArtwork.value, () => options.coverVersion.value,
    () => options.trackId?.value, () => true, () => false, decodeArtwork);
  return { backgroundCoverUrl: resource.url, displayCoverUrl: resource.url, handleCoverError: resource.fail };
}
