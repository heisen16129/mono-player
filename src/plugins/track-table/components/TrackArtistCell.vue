<script setup lang="ts">
import { useTrackLinks } from '../composables/useTrackLinks';
const { artists } = useTrackLinks();
defineProps<{
  artistNames: string[];
}>();

</script>

<template>
  <span
    v-if="artists"
    class="track-artist-cell track-artist-links"
    :title="artistNames.join(' & ')"
  >
    <template v-for="(artistName, index) in artistNames" :key="`${artistName}-${index}`">
      <span v-if="index > 0" class="track-artist-separator">&nbsp;&amp;&nbsp;</span>
      <button
        class="track-artist-link"
        type="button"
        @click.stop="artists?.open(artistName)"
      >
        {{ artistName }}
      </button>
    </template>
  </span>
  <span v-else class="track-artist-cell" :title="artistNames.join(' & ')">{{ artistNames.join(' & ') }}</span>
</template>

<style scoped>
.track-artist-cell {
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-artist-links {
  display: block;
  max-width: 100%;
}

.track-artist-separator {
  color: color-mix(in srgb, var(--smw-text-secondary) 72%, transparent);
}

.track-artist-link {
  max-width: 100%;
  vertical-align: bottom;
  min-width: 0;
  padding: 0;
  border: 0;
  color: inherit;
  background: transparent;
  cursor: pointer;
  font: inherit;
  overflow: hidden;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-artist-link:hover {
  color: var(--smw-button-primary);
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--smw-button-primary) 64%, transparent);
  text-underline-offset: 4px;
}

.track-artist-link:focus-visible {
  border-radius: 4px;
  outline: 2px solid color-mix(in srgb, var(--smw-button-primary) 42%, transparent);
  outline-offset: 3px;
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--smw-button-primary) 64%, transparent);
  text-underline-offset: 4px;
}
</style>
