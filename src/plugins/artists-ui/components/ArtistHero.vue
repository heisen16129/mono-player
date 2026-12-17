<script setup lang="ts">
import { UserRound } from '@lucide/vue';
import AlbumArtwork from '../../albums-ui/AlbumArtwork.vue';
import type { ArtistGroup } from '../../../types/library';

defineProps<{
  title: string;
  trackCountLabel: string;
  cover?: ArtistGroup['cover'];
}>();
</script>

<template>
  <div class="collection-hero collection-hero-compact artist-hero">
    <AlbumArtwork class="collection-hero-cover artist-hero-icon" :track="cover">
      <template #fallback><UserRound :size="34" /></template>
    </AlbumArtwork>
    <div>
      <h2>{{ title }}</h2>
      <p>{{ trackCountLabel }}</p>
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
@import '../../workspace-view/components/collectionHeroLayout.css';

.artist-hero-icon {
  color: var(--smw-text-primary);
}

.artist-hero h2 {
  margin: 0 0 8px;
  color: var(--smw-text-primary);
  font: var(--smw-font-page-title);
}

.artist-hero p {
  margin: 0;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
