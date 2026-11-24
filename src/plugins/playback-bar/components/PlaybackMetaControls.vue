<script setup lang="ts">
import type { Locale, Track } from '../../../types/music';
import type { PluginPlaybackQuality, PluginPlaybackQualityOption } from '../../../types/plugin';
import DesktopLyricsEntryButton from './DesktopLyricsEntryButton.vue';
import DockDownloadButton from './DockDownloadButton.vue';
import PlaybackOptionControls from './PlaybackOptionControls.vue';

defineProps<{
  activeTrack: Track | null;
  isActiveTrackDownloaded: boolean;
  isActiveTrackDownloading: boolean;
  isMuted: boolean;
  isPlaying: boolean;
  locale: Locale;
  lyricFormat: string | null;
  lyricFormatLabel: string;
  lyricFormats: string[];
  onlineQuality: PluginPlaybackQuality;
  onlineQualityLabel: string;
  onlineQualityOptions: PluginPlaybackQualityOption[];
  playbackRate: number;
  playbackRateLabel: string;
  showActiveTrackDownload: boolean;
  showLyricFormat: boolean;
  showOnlineQuality: boolean;
  volume: number;
}>();

const emit = defineEmits<{
  downloadActiveTrack: [];
  lyricFormatChange: [format: string];
  onlineQualityChange: [quality: PluginPlaybackQuality];
  openDesktopLyrics: [];
  toggleMute: [];
  updatePlaybackRate: [value: number];
  updateVolume: [value: number];
}>();
</script>

<template>
  <div class="playback-meta">
    <slot name="actions" />
    <DockDownloadButton
      v-if="showActiveTrackDownload"
      :is-downloaded="isActiveTrackDownloaded"
      :is-downloading="isActiveTrackDownloading"
      @download="emit('downloadActiveTrack')"
    />
    <PlaybackOptionControls
      :lyric-format="lyricFormat"
      :lyric-format-label="lyricFormatLabel"
      :lyric-formats="lyricFormats"
      :online-quality="onlineQuality"
      :online-quality-label="onlineQualityLabel"
      :online-quality-options="onlineQualityOptions"
      :show-lyric-format="showLyricFormat"
      :show-online-quality="showOnlineQuality"
      @lyric-format-change="emit('lyricFormatChange', $event)"
      @online-quality-change="emit('onlineQualityChange', $event)"
    />
    <DesktopLyricsEntryButton @open="emit('openDesktopLyrics')" />

    <slot name="controls" />
    <slot name="trailing-actions" />
  </div>
</template>

<style scoped>
.playback-meta {
  display: flex;
  grid-column: 3;
  gap: 8px;
  align-items: center;
  justify-content: end;
  color: var(--smw-text-body);
  font-size: 12px;
}

.playback-meta :deep(.icon-button) {
  box-sizing: border-box;
  flex: 0 0 28px;
  width: 28px;
  min-width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 8px;
  color: var(--smw-text-body);
  line-height: 0;
}

.playback-meta :deep(svg) {
  width: 18px;
  height: 18px;
  stroke-width: 2;
}
</style>
