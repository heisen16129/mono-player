<script setup lang="ts">
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';
import type { PlaybackQueueEntry } from '../../../../packages/plugin-contracts/src/playback';
import PlaybackQueueHeader from './PlaybackQueueHeader.vue';
import PlaybackQueueList from './PlaybackQueueList.vue';

defineOptions({ inheritAttrs: false });

defineProps<{
  activeTrack: Track | null;
  isPlaying: boolean;
  isPreparingActiveTrack: boolean;
  locale: Locale;
  queueTracks: readonly PlaybackQueueEntry[];
  showTrackCovers: boolean;
  showTrackNumbers: boolean;
}>();

const emit = defineEmits<{
  locate: [];
  playTrack: [track: Track];
  setControl: [element: unknown];
  setLocator: [locator?: (id: number) => Promise<void>];
}>();
</script>

<template>
  <div :ref="(element) => emit('setControl', element)" data-window-no-drag class="queue-popover" role="dialog" :aria-label="t(locale, 'nowPlayingQueue')">
    <PlaybackQueueHeader :active-track="activeTrack" :locale="locale" :queue-tracks="queueTracks" @locate="emit('locate')" />

    <PlaybackQueueList
      :active-track="activeTrack"
      :is-playing="isPlaying"
      :is-preparing-active-track="isPreparingActiveTrack"
      :locale="locale"
      :queue-tracks="queueTracks"
      :show-track-covers="showTrackCovers"
      :show-track-numbers="showTrackNumbers"
      @play-track="emit('playTrack', $event)"
      @set-locator="emit('setLocator', $event)"
    />
  </div>
</template>

<style scoped>
.queue-popover {
  position: fixed;
  right: var(--player-dock-padding-x, 24px);
  bottom: calc(var(--player-height) + 8px);
  z-index: 240;
  display: grid;
  width: min(360px, calc(100vw - 28px));
  max-height: min(460px, calc(100vh - 148px));
  overflow: hidden;
  border: 1px solid var(--smw-border-soft);
  border-radius: var(--smw-overlay-radius);
  background: var(--smw-bg-workspace);
  box-shadow: var(--smw-overlay-shadow);
}

:global(.mono-window.lyrics-open .queue-popover) {
  --smw-text-primary: rgba(255, 255, 255, 0.96);
  --smw-text-body: rgba(255, 255, 255, 0.9);
  --smw-text-secondary: rgba(255, 255, 255, 0.68);
  --smw-icon-muted: rgba(255, 255, 255, 0.66);
  --smw-border-soft: rgba(255, 255, 255, 0.18);
  --smw-bg-hover: rgba(255, 255, 255, 0.08);
  --smw-bg-selected: rgba(255, 255, 255, 0.16);
  --smw-scrollbar-thumb: rgba(255, 255, 255, 0.34);
  --smw-scrollbar-thumb-hover: rgba(255, 255, 255, 0.52);
  border-color: var(--lyrics-glass-border);
  background: var(--lyrics-glass-bg);
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.22);
  backdrop-filter: var(--lyrics-glass-filter);
}

</style>
