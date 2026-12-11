<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { useTrackTableVirtualScroll } from '../../track-table/composables/useTrackTableVirtualScroll';
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';
import PlaybackQueueTrackRow from './PlaybackQueueTrackRow.vue';

const props = defineProps<{
  activeTrack: Track | null;
  isPlaying: boolean;
  isPreparingActiveTrack: boolean;
  locale: Locale;
  queueTracks: readonly Track[];
  showTrackCovers: boolean;
  showTrackNumbers: boolean;
}>();

const emit = defineEmits<{
  playTrack: [track: Track];
  setLocator: [locator?: (id: number) => Promise<void>];
}>();

const rowHeight = 48;
const { setRowsElement, visibleTracks, startIndex, paddingTop, paddingBottom, scrollToTrack } =
  useTrackTableVirtualScroll({ tracks: () => props.queueTracks, rowHeight });
onMounted(() => emit('setLocator', scrollToTrack));
onBeforeUnmount(() => emit('setLocator', undefined));
</script>

<template>
  <div v-show="queueTracks.length > 0" class="queue-list">
    <div :ref="setRowsElement" class="queue-rows"
      :style="{ '--queue-row-height': rowHeight + 'px', paddingTop: paddingTop + 'px', paddingBottom: paddingBottom + 'px' }">
      <PlaybackQueueTrackRow
        v-for="(track, index) in visibleTracks"
        :key="`${track.id}-${startIndex + index}`"
        :active="activeTrack?.id === track.id"
        :index="startIndex + index"
        :is-loading="isPreparingActiveTrack && activeTrack?.id === track.id"
        :is-playing="isPlaying"
        :locale="locale"
        :show-track-covers="showTrackCovers"
        :show-track-numbers="showTrackNumbers"
        :track="track"
        @play-track="emit('playTrack', $event)"
      />
    </div>
  </div>

  <p v-if="!queueTracks.length" class="queue-empty">{{ t(locale, 'emptyQueue') }}</p>
</template>

<style scoped>
.queue-list {
  overflow-anchor: none;
  max-height: 390px;
  overflow: auto;
  padding: 8px;
}

.queue-rows {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.queue-empty {
  margin: 0;
  padding: 30px 16px;
  color: var(--smw-text-secondary);
  text-align: center;
}
</style>
