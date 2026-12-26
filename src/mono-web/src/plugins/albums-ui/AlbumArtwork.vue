<script setup lang="ts">
import { Disc3 } from '@lucide/vue';
import { useArtworkResource } from '../../composables/useArtworkResource';
import type { Track } from '../../types/music';

const props = withDefaults(defineProps<{ track?: Pick<Track, 'id' | 'artwork' | 'associatedArtwork' | 'coverVersion'>; iconSize?: number }>(), { iconSize: 18 });
const { url, fail } = useArtworkResource(
  () => props.track?.associatedArtwork || props.track?.artwork,
  () => props.track?.coverVersion,
  () => props.track?.id,
);
</script>

<template>
  <span class="album-artwork" aria-hidden="true">
    <img v-if="url" :src="url" alt="" loading="lazy" @error="fail" />
    <slot v-else name="fallback"><Disc3 :size="iconSize" /></slot>
  </span>
</template>

<style scoped>
.album-artwork {
  display: grid;
  aspect-ratio: 1;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--smw-border);
  border-radius: 50%;
  background: var(--smw-bg-input);
}
.album-artwork img { display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
