<script setup lang="ts">
import { useTrackLinks } from '../composables/useTrackLinks';
const { albums } = useTrackLinks();
defineProps<{
  album: string | null;
  fallback: string;
}>();
</script>

<template>
  <span class="track-album-cell" :title="album || fallback">
    <button v-if="albums && album?.trim()" class="track-album-link" type="button" @click.stop="albums?.open(album.trim())">{{ album }}</button>
    <template v-else>{{ album || fallback }}</template>
  </span>
</template>

<style scoped>
.track-album-cell {
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
  font: var(--smw-font-caption);
}

.track-album-link {
  max-width: 100%;
  padding: 0;
  border: 0;
  color: inherit;
  background: transparent;
  cursor: pointer;
  font: inherit;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

.track-album-link:hover,
.track-album-link:focus-visible {
  color: var(--smw-button-primary);
  text-decoration: underline dotted;
  text-underline-offset: 4px;
}
</style>
