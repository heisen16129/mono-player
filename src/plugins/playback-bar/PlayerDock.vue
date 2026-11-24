<script setup lang="ts">
import { SlotOutlet, useSlotOutlet } from '../ui-renderer/renderer';
import { computed, ref } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { usePlaybackNotifications } from '../../composables/usePlaybackNotifications';
import { usePlayerDockControlBindings } from '../../composables/usePlayerDockControlBindings';
import { usePlayerDockLabels } from '../../composables/usePlayerDockLabels';
import { usePlayerDockCover } from '../../composables/usePlayerDockCover';
import { usePlayerDockLifecycle } from '../../composables/usePlayerDockLifecycle';
import { usePlayerDockProgress } from '../../composables/usePlayerDockProgress';
import { usePlayerDockRuntime } from '../../composables/usePlayerDockRuntime';
import { usePlayerDockTransportRequests } from '../../composables/usePlayerDockTransportRequests';
import type { PlayerDockEmits, PlayerDockProps } from '../../types/playerDock';
import type { PlayerDockController } from '../../types/playerDockController';
import NowPlayingInfo from './components/NowPlayingInfo.vue';
import { useNotifications } from '../../composables/useNotifications';

const props = defineProps<PlayerDockProps>();

const emit = defineEmits<PlayerDockEmits>();

const player = usePlayerStore();
const isPlaying = ref(false);
const rustBackendActive = ref(false);
const playbackRate = ref(1);

const { notify } = useNotifications();
const {
  showOutputDeviceFallbackNotice,
  showPlaybackError,
  showPlaybackNotice,
} = usePlaybackNotifications({
  getLocale: () => player.settings.locale,
  onPlaybackError: (message) => emit('playbackError', message),
  onNotify: notify,
});


const {
  currentTime,
  progress,
  totalDuration,
  totalDurationLabel,
  commitSeekAudio,
  previewSeekAudio,
  seekPlaybackTo,
  setPlaybackTime,
  startSmoothProgress,
  stopSmoothProgress,
  syncPlaybackTimeFromRust,
  syncSmoothProgressBase,
} = usePlayerDockProgress({
  activeTrack: computed(() => props.activeTrack),
  isPlaying,
  isPreparingActiveTrack: computed(() => props.isPreparingActiveTrack),
  playbackRate,
  rustBackendActive,
  onError: showPlaybackError,
  onRequestInitialPlayback: (startTime) => emit('requestInitialPlayback', startTime),
  onTimeChange: (value) => emit('timeChange', value),
});

const {
  changePlaybackRate,
  changeVolume,
  isMuted,
  toggleMute,
  togglePlayback,
  volume,
} = usePlayerDockRuntime({
  activeTrack: computed(() => props.activeTrack),
  isPlaying,
  isPreparingActiveTrack: computed(() => props.isPreparingActiveTrack),
  playbackRate,
  progress: {
    setPlaybackTime,
    startSmoothProgress,
    stopSmoothProgress,
    syncPlaybackTimeFromRust,
    syncSmoothProgressBase,
  },
  restoreRequestId: computed(() => props.restoreRequestId),
  restoreTime: computed(() => props.restoreTime),
  rustBackendActive,
  togglePlaybackRequestId: computed(() => props.togglePlaybackRequestId),
  onOutputDeviceFallback: showOutputDeviceFallbackNotice,
  onPlaybackError: showPlaybackError,
  onPlaybackNotice: (message) => showPlaybackNotice(`播放失败：${message}`),
  onPlaybackStateChange: (playing) => emit('playbackStateChange', playing),
  onSeamlessAdvance: (track) => emit('seamlessAdvance', track),
});

const {
  coverUrl,
  dockStyle,
  handleCoverError,
  hasThemeBackground,
} = usePlayerDockCover({
  activeTrack: computed(() => props.activeTrack),
});

const {
  lyricFormatLabel,
  onlineQualityLabel,
  playbackLabel,
  playbackRateLabel,
} = usePlayerDockLabels({
  locale: () => player.settings.locale,
  lyricFormat: () => props.lyricFormat,
  lyricFormats: () => props.lyricFormats,
  onlineQuality: () => props.activeTrack?.quality?.actualQuality ?? '',
  onlineQualityOptions: () => props.activeTrack?.quality?.options ?? [],
  playbackRate,
});

const {
  requestFavoriteToggle,
  requestNextTrack,
  requestPlaybackModeToggle,
  requestPreviousTrack,
} = usePlayerDockTransportRequests({
  onNext: () => emit('playNext'),
  onPrevious: () => emit('playPrevious'),
  onToggleFavorite: () => emit('toggleFavorite'),
  onTogglePlaybackMode: () => emit('togglePlaybackMode'),
});

usePlayerDockLifecycle({
  getSeekRequestId: () => props.seekRequestId,
  getSeekTime: () => props.seekTime,
  seekPlaybackTo,
});

const {
  nowPlayingInfoProps,
  playbackMetaControlProps,
  transportControlProps,
} = usePlayerDockControlBindings({
  meta: {
    activeTrack: () => props.activeTrack,
    isActiveTrackDownloaded: () => props.isActiveTrackDownloaded,
    isActiveTrackDownloading: () => props.isActiveTrackDownloading,
    isMuted: () => isMuted.value,
    isPlaying: () => isPlaying.value,
    locale: () => player.settings.locale,
    lyricFormat: () => props.lyricFormat,
    lyricFormatLabel: () => lyricFormatLabel.value,
    lyricFormats: () => props.lyricFormats,
    onlineQuality: () => props.activeTrack?.quality?.actualQuality ?? '',
    onlineQualityLabel: () => onlineQualityLabel.value,
    onlineQualityOptions: () => props.activeTrack?.quality?.options ?? [],
    playbackRate: () => playbackRate.value,
    playbackRateLabel: () => playbackRateLabel.value,
    showActiveTrackDownload: () => props.showActiveTrackDownload,
    showLyricFormat: () => props.showLyricFormat,
    showOnlineQuality: () => Boolean(props.activeTrack?.quality?.options.length),
    volume: () => volume.value,
  },
  nowPlaying: {
    activeTrack: () => props.activeTrack,
    coverUrl: () => coverUrl.value,
    currentTime: () => currentTime.value,
    locale: () => player.settings.locale,
    lyricsOpen: () => props.lyricsOpen,
    totalDurationLabel: () => totalDurationLabel.value,
  },
  transport: {
    activeTrack: () => props.activeTrack,
    isFavorite: () => props.isFavorite,
    isPlaying: () => isPlaying.value,
    locale: () => player.settings.locale,
    playbackMode: () => props.playbackMode,
    playbackModeLabel: () => props.playbackModeLabel,
  },
});

const playerDockController: PlayerDockController = {
  controlsOutlet: useSlotOutlet(),
  playbackMetaControlProps,
  transportControlProps,
  progress,
  totalDuration,
  togglePlayback,
  requestNextTrack,
  requestPreviousTrack,
  requestFavoriteToggle,
  requestPlaybackModeToggle,
  previewSeekAudio,
  commitSeekAudio,
  changeVolume,
  toggleMute,
  changePlaybackRate,
  downloadActiveTrack: () => emit('downloadActiveTrack'),
  changeLyricFormat: (format) => emit('lyricFormatChange', format),
  changeOnlineQuality: (quality) => emit('onlineQualityChange', quality),
  openDesktopLyrics: () => emit('openDesktopLyrics'),
};

defineExpose({ getController: () => playerDockController });
</script>

<template>
  <footer
    class="player-dock"
    :class="{ 'has-cover-background': coverUrl && !hasThemeBackground }"
    :style="dockStyle"
    @mouseenter="emit('mouseenter')"
    @mouseleave="emit('mouseleave')"
  >
    <NowPlayingInfo
      v-bind="nowPlayingInfoProps"
      @cover-error="handleCoverError"
      @open-lyrics="emit('openLyrics')"
    />

    <SlotOutlet name="player.controls" :slot-props="{ scene: 'dock', controller: playerDockController, label: playbackLabel }" />
  </footer>
</template>

<style scoped>
.player-dock {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 30;
  grid-row: 2;
  display: grid;
  grid-template-columns: minmax(240px, 1fr) minmax(240px, 390px) minmax(340px, 1.35fr);
  gap: 14px;
  align-items: center;
  min-height: var(--player-height);
  padding: 10px var(--player-dock-padding-x);
  border-top: 1px solid var(--smw-window-border);
  background: var(--smw-player-bg);
  transition:
    transform 260ms cubic-bezier(0.22, 0.76, 0.22, 1),
    opacity 180ms ease,
    border-color 180ms ease,
    background-color 180ms ease;
  will-change: transform, opacity;
}

</style>
