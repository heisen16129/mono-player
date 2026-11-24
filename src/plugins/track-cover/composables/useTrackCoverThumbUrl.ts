import { type MaybeRefOrGetter, toValue } from 'vue';
import type { Track } from '../../../types/music';
import { useArtworkResource } from '../../../composables/useArtworkResource';

export function useTrackCoverThumbUrl(track: MaybeRefOrGetter<Track>, enabled: () => boolean = () => true) {
  const resource = useArtworkResource(() => toValue(track).artwork, () => toValue(track).coverVersion, () => toValue(track).id, enabled);
  return { coverUrl: resource.url, handleImageError: resource.fail };
}
