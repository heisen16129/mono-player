<script setup lang="ts">
import { UserRound } from '@lucide/vue';
import AlbumArtwork from '../../albums-ui/AlbumArtwork.vue';
import type { ArtistGroup } from '../../../types/library';

defineProps<{
  name: string;
  cover?: ArtistGroup['cover'];
  selected: boolean;
  songCountLabel: string;
}>();

const emit = defineEmits<{
  select: [];
}>();
</script>

<template>
  <button
    class="artist-row"
    :class="{ selected }"
    type="button"
    @click="emit('select')"
  >
    <AlbumArtwork class="artist-avatar" :track="cover">
      <template #fallback><UserRound :size="18" /></template>
    </AlbumArtwork>
    <span>
      <strong>{{ name }}</strong>
      <small>{{ songCountLabel }}</small>
    </span>
  </button>
</template>

<style scoped>
.artist-row {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  margin-right: -12px;
  padding: 4px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.artist-row:hover,
.artist-row.selected {
  background: var(--smw-bg-selected);
}

.artist-avatar {
  width: 38px;
  height: 38px;
  color: var(--smw-text-primary);
}

.artist-row strong,
.artist-row small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.artist-row strong {
  color: var(--smw-text-primary);
  font: var(--smw-font-nav);
}

.artist-row small {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
