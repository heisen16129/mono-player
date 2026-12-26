import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';
import type { Track } from '../../../types/music';

interface TrackTableRowStateOptions {
  favoriteTrackIds: MaybeRefOrGetter<number[]>;
  isFavoriteTrack?: MaybeRefOrGetter<((track: Track) => boolean) | undefined>;
}

export function useTrackTableRowState(options: TrackTableRowStateOptions) {
  const favoriteTrackIdSet = computed(() => new Set(toValue(options.favoriteTrackIds)));

  function isFavoriteTrack(track: Track) {
    const customIsFavoriteTrack = toValue(options.isFavoriteTrack);
    if (customIsFavoriteTrack) return customIsFavoriteTrack(track);

    return favoriteTrackIdSet.value.has(track.id);
  }

  return {
    isFavoriteTrack,
  };
}
