<script setup lang="ts">
import { useTrackLinks } from '../composables/useTrackLinks';
import { useTrackArtistMarquee } from '../composables/useTrackArtistMarquee';
const { artists } = useTrackLinks();
const props = defineProps<{
  artistNames: string[];
}>();

const { setContainer, setText, overflowing, marqueeStyle, start, updatePointer, stop } = useTrackArtistMarquee(() => props.artistNames);
</script>

<template>
  <span
    :ref="setContainer"
    class="track-artist-cell"
    :class="{ 'is-overflowing': overflowing }"
    :style="marqueeStyle"
    :title="artistNames.join(' & ')"
    @pointerenter="start"
    @pointermove="updatePointer"
    @pointerleave="stop"
    @pointercancel="stop"
  >
    <span class="track-artist-marquee-track">
      <span
        v-for="copy in overflowing ? 2 : 1"
        :key="copy"
        :ref="copy === 1 ? setText : undefined"
        class="track-artist-marquee-text"
        :aria-hidden="copy > 1 ? true : undefined"
      >
        <template v-if="artists">
          <template v-for="(artistName, index) in artistNames" :key="`${artistName}-${index}`">
            <span v-if="index > 0" class="track-artist-separator">&nbsp;&amp;&nbsp;</span>
            <button
              class="track-artist-link"
              type="button"
              :tabindex="copy > 1 ? -1 : undefined"
              @click.stop="artists?.open(artistName)"
            >
              {{ artistName }}
            </button>
          </template>
        </template>
        <template v-else>{{ artistNames.join(' & ') }}</template>
      </span>
    </span>
  </span>
</template>

<style scoped>
.track-artist-cell {
  display: block;
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
  font: var(--smw-font-caption);
}

.track-artist-marquee-track {
  display: contents;
}

.track-artist-marquee-text {
  display: contents;
}

.track-artist-marquee-text[aria-hidden='true'] {
  display: none;
}

.track-artist-cell:hover .track-artist-marquee-track {
  display: inline-flex;
  gap: 36px;
  min-width: 100%;
  transform: translateX(0);
}

.track-artist-cell:hover .track-artist-marquee-text {
  display: inline-flex;
  align-items: baseline;
  flex: 0 0 auto;
}

.track-artist-cell.is-overflowing:hover .track-artist-marquee-track {
  animation: track-artist-marquee var(--track-artist-marquee-duration) linear infinite;
}

@keyframes track-artist-marquee {
  to { transform: translateX(calc(0px - var(--track-artist-marquee-distance))); }
}

.track-artist-separator {
  color: color-mix(in srgb, var(--smw-text-secondary) 72%, transparent);
}

.track-artist-link {
  flex: 0 0 auto;
  max-width: 100%;
  vertical-align: bottom;
  min-width: 0;
  padding: 0;
  border: 0;
  color: inherit;
  background: transparent;
  cursor: inherit;
  font: inherit;
  overflow: hidden;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-artist-cell:hover .track-artist-link {
  max-width: none;
  overflow: visible;
}

.track-artist-cell.has-hovered-link {
  cursor: pointer;
}

.track-artist-link.is-hovered {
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
