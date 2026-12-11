import { computed, inject, ref, watch, type InjectionKey, type MaybeRefOrGetter, toValue } from 'vue';
import type { Track } from '../../../types/music';
import { useArtworkResource } from '../../../composables/useArtworkResource';

export const cachedThumbnail: InjectionKey<(track: Track) => string | undefined> = Symbol('cachedThumbnail');

export function useTrackCoverThumbUrl(track: MaybeRefOrGetter<Track>, enabled: () => boolean = () => true) {
  const lookup = inject(cachedThumbnail, undefined);
  const local = computed(() => lookup?.(toValue(track)));
  const failed = ref(false);
  if (lookup) watch([local, () => toValue(track).id], () => { failed.value = false; }, { flush: 'sync' });
  const source = () => !failed.value && local.value ? local.value : toValue(track).artwork;
  const resource = useArtworkResource(source, () => toValue(track).coverVersion, () => toValue(track).id, enabled);
  function handleImageError() {
    if (local.value && !failed.value) failed.value = true;
    else resource.fail();
  }
  return { coverUrl: resource.url, handleImageError };
}
