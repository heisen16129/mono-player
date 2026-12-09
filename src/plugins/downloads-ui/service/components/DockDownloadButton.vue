<script setup lang="ts">
import { toRef } from 'vue';
import { useDownloadTrackState } from '../useTrackState';
import { CheckCircle2, Download } from '@lucide/vue';
import SpinnerIcon from '../../../spinner-icon/SpinnerIcon.vue';

import type { Track } from '../../../../types/music';
import { useDownloadActions } from '../useActions';
import { selectedLyricFormatByTrack, lyricTrackKey } from '../../../lyrics-search/formatSelection';
const props = defineProps<{ track: Track | null }>();
const { visible, isDownloaded, isDownloading } = useDownloadTrackState(toRef(props, 'track'));
const { download } = useDownloadActions();
function startDownload() {
  const track = props.track;
  if (!track || isDownloaded.value || isDownloading.value) return;
  void download(track, {
    usePlaybackSource: true,
    preferredQuality: track.quality?.actualQuality ?? null,
    lyricFormat: selectedLyricFormatByTrack.value.get(lyricTrackKey(track)) ?? track.associatedLyrics?.defaultFormat ?? track.lyrics?.defaultFormat ?? null,
    trackLyrics: track.associatedLyrics ?? track.lyrics ?? null,
  });
}
</script>

<template>
  <button
    v-if="visible"
    class="icon-button dock-download-button"
    :class="{ 'is-downloaded': isDownloaded, 'is-downloading': isDownloading }"
    type="button"
    :disabled="isDownloaded || isDownloading"
    :aria-label="isDownloaded ? '已下载' : isDownloading ? '下载中' : '下载'"
    :title="isDownloaded ? '已下载' : isDownloading ? '下载中' : '下载'"
    @click="startDownload"
  >
    <CheckCircle2 v-if="isDownloaded" :size="18" />
    <SpinnerIcon v-else-if="isDownloading" :size="18" />
    <Download v-else :size="18" />
  </button>
</template>

<style scoped>
.dock-download-button {
  width: 28px;
  min-width: 28px;
  height: 28px;
  border-radius: 8px;
  color: var(--smw-text-body);
}

.dock-download-button svg {
  width: 18px;
  height: 18px;
  stroke-width: 2;
}

.dock-download-button.is-downloaded {
  color: var(--smw-button-primary);
  cursor: default;
  opacity: 0.92;
}

.dock-download-button.is-downloaded:hover,
.dock-download-button.is-downloaded:focus-visible {
  background: color-mix(in srgb, var(--smw-button-primary) 14%, transparent);
}

.dock-download-button.is-downloading {
  color: var(--smw-button-primary);
  cursor: default;
  opacity: 0.92;
}

.dock-download-button.is-downloading:hover,
.dock-download-button.is-downloading:focus-visible {
  background: color-mix(in srgb, var(--smw-button-primary) 14%, transparent);
}

.dock-download-button.is-downloading svg {
  animation: spin 760ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
