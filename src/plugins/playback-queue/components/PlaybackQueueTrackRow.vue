<script setup lang="ts">
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';
import { artistLabel } from '../../../utils/artist';
import { SlotOutlet } from '../../ui-slots/renderer';
import PlaybackQueueTrackDuration from './PlaybackQueueTrackDuration.vue';
import PlaybackQueueTrackInfo from './PlaybackQueueTrackInfo.vue';

defineProps<{
  active: boolean;
  index: number;
  isLoading: boolean;
  isPlaying: boolean;
  locale: Locale;
  showTrackCovers: boolean;
  showTrackNumbers: boolean;
  track: Track;
}>();

const emit = defineEmits<{
  playTrack: [track: Track];
  setTrackRef: [trackId: number, element: unknown];
}>();
</script>

<template>
  <button
    :ref="(element) => emit('setTrackRef', track.id, element)"
    class="queue-track"
    :class="{
      'is-current': active,
      'has-index': showTrackNumbers,
      'has-cover': showTrackCovers,
    }"
    type="button"
    @dblclick="emit('playTrack', track)"
  >
    <span v-if="showTrackNumbers" class="queue-index">
      {{ index + 1 }}
    </span>
    <SlotOutlet v-if="showTrackCovers" name="playback-queue.row.cover" :slot-props="{ track, active, playing: isPlaying, loading: isLoading, class: 'queue-cover' }" />
    <PlaybackQueueTrackInfo :artist="artistLabel(track.artist, t(locale, 'unknownArtist'))" :title="track.title" />
    <PlaybackQueueTrackDuration :duration="track.duration" />
  </button>
</template>

<style scoped>
.queue-track {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  min-height: 48px;
  border: 0;
  border-radius: 6px;
  color: var(--smw-text-body);
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.queue-track.has-index {
  grid-template-columns: 28px minmax(0, 1fr) auto;
}

.queue-track.has-cover {
  grid-template-columns: 30px minmax(0, 1fr) auto;
}

.queue-track.has-index.has-cover {
  grid-template-columns: 28px 30px minmax(0, 1fr) auto;
}

.queue-track:hover {
  background: var(--smw-bg-hover);
}

.queue-track.is-current {
  color: var(--smw-text-primary);
  background: var(--smw-bg-selected);
}

.queue-index {
  display: grid;
  place-items: center;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

.queue-cover {
  justify-self: center;
}

</style>
