<script setup lang="ts">
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';
import { SlotOutlet } from '../../ui-slots/renderer';
import NowPlayingTimePair from './NowPlayingTimePair.vue';
import NowPlayingTrackInfo from './NowPlayingTrackInfo.vue';

defineProps<{
  activeTrack: Track | null;
  currentTime: number;
  locale: Locale;
  lyricsOpen: boolean;
  totalDurationLabel: string;
}>();

</script>

<template>
  <div class="mini-now">
    <SlotOutlet name="player.cover" :slot-props="{ activeTrack, locale, lyricsOpen }" />
    <NowPlayingTrackInfo :active-track="activeTrack" :locale="locale" :lyrics-open="lyricsOpen" />
    <NowPlayingTimePair class="mini-now-time" :current-time="currentTime" :total-duration-label="totalDurationLabel" />
  </div>
</template>

<style scoped>
.mini-now {
  display: grid;
  grid-column: 1;
  grid-template-columns: 52px minmax(0, 180px) max-content;
  justify-content: start;
  gap: 12px;
  align-items: center;
  min-width: 0;
}

.mini-now-time {
  margin-left: 12px;
}

</style>
