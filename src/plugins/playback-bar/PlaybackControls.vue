<script setup lang="ts">
import { computed } from 'vue';
import { ChevronsDown } from '@lucide/vue';
import { SlotOutlet } from '../ui-renderer/renderer';
import type { PlayerDockController } from '../../types/playerDockController';
import type { LyricsRendererContext } from '../../types/lyricsRenderer';
import PlaybackMetaControls from './components/PlaybackMetaControls.vue';
import PlaybackProgressBar from './components/PlaybackProgressBar.vue';
import TransportControls from './components/TransportControls.vue';
import PlaybackGlass from './components/PlaybackGlass.vue';
import { usePlayerStore } from '../../stores/player';

defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{
  scene: 'dock' | 'lyrics';
  controller: PlayerDockController;
  lyrics?: Pick<LyricsRendererContext, 'close' | 'currentTime' | 'duration' | 'label' | 'coverUrl' | 'title' | 'artist'>;
  label?: string;
  showProgress?: boolean;
  progressOnly?: boolean;
  autoHidden?: boolean;
  setHovered?: (hovered: boolean) => void;
}>(), { showProgress: true, progressOnly: false });
const player = usePlayerStore();
const meta = computed(() => props.controller.playbackMetaControlProps.value);
const transport = computed(() => props.controller.transportControlProps.value);
const actionProps = computed(() => ({ track: meta.value.activeTrack, isPlaying: meta.value.isPlaying, locale: meta.value.locale, scene: props.scene }));
function formatTime(value: number | null | undefined) {
  if (!Number.isFinite(value)) return '--:--';
  const total = Math.max(0, Math.round(value as number));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
</script>

<template>
  <PlaybackProgressBar
    v-if="progressOnly"
    class="lyrics-renderer-collapsed-progress"
    :duration="controller.totalDuration.value"
    :label="label || lyrics?.label || ''"
    :value="controller.progress.value"
    @input="controller.previewSeekAudio"
    @change="controller.commitSeekAudio"
  />
  <component v-else :is="scene === 'lyrics' ? 'footer' : 'div'"
    :class="[scene === 'lyrics' ? 'lyrics-renderer-player-bar' : 'playback-controls-dock', { 'auto-hidden': autoHidden }]"
    @pointerenter="setHovered?.(true)" @pointerleave="setHovered?.(false)">
    <PlaybackGlass v-if="scene === 'lyrics'" />
    <div v-if="showProgress" :class="scene === 'lyrics' ? 'floating-progress' : 'progress-wrapper'">
      <span v-if="scene === 'lyrics'" class="lyrics-progress-time">{{ formatTime(lyrics?.currentTime) }}</span>
      <PlaybackProgressBar
        :duration="controller.totalDuration.value"
        :label="label || lyrics?.label || ''"
        :value="controller.progress.value"
        @input="controller.previewSeekAudio"
        @change="controller.commitSeekAudio"
      />
      <span v-if="scene === 'lyrics'" class="lyrics-progress-time">{{ formatTime(lyrics?.duration) }}</span>
    </div>
    <div v-if="scene === 'lyrics'" class="lyrics-renderer-now-playing">
      <button class="lyrics-renderer-cover-button" type="button" aria-label="收起歌词页" @click="lyrics?.close()">
        <img v-if="lyrics?.coverUrl" :src="lyrics.coverUrl" alt="">
        <ChevronsDown class="lyrics-renderer-cover-collapse-icon" :size="24" />
      </button>
      <div class="lyrics-renderer-track-info"><span>{{ lyrics?.title }}</span><span>{{ lyrics?.artist }}</span></div>
    </div>
    <TransportControls
      v-bind="transport"
      @next="controller.requestNextTrack"
      @previous="controller.requestPreviousTrack"
      @toggle-favorite="controller.requestFavoriteToggle"
      @toggle-playback="controller.togglePlayback"
      @toggle-playback-mode="controller.requestPlaybackModeToggle"
    />
    <PlaybackMetaControls
      v-bind="meta"
      @download-active-track="controller.downloadActiveTrack"
      @lyric-format-change="controller.changeLyricFormat"
      @online-quality-change="controller.changeOnlineQuality"
      @open-desktop-lyrics="controller.openDesktopLyrics"
      @toggle-mute="controller.toggleMute"
      @update-playback-rate="controller.changePlaybackRate"
      @update-volume="controller.changeVolume"
    >
      <template #actions><SlotOutlet name="player.actions" :slot-props="actionProps" /></template>
      <template #controls><SlotOutlet name="player.controls.extra" /></template>
      <template #trailing-actions>
        <button v-if="scene === 'lyrics'" type="button" class="icon-button auto-hide-toggle"
          title="控制栏自动隐藏" aria-label="控制栏自动隐藏" :aria-pressed="player.settings.autoHideLyricsDock"
          @click="player.setAutoHideLyricsDock(!player.settings.autoHideLyricsDock)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">
            <path d="M5 8h14M8 12h8M10 16h4" />
          </svg>
        </button>
        <SlotOutlet name="player.trailing-actions" :slot-props="actionProps" />
      </template>
    </PlaybackMetaControls>
  </component>
</template>

<style scoped>
.playback-controls-dock { display: contents; }
.lyrics-renderer-collapsed-progress { top: auto; bottom: -7px; }

.lyrics-renderer-player-bar {
  --smw-text-primary: rgba(255, 255, 255, 0.96);
  --smw-text-body: rgba(255, 255, 255, 0.8);
  --smw-text-secondary: rgba(255, 255, 255, 0.68);
  --smw-icon-muted: rgba(255, 255, 255, 0.66);
  --smw-bg-hover: rgba(255, 255, 255, 0.1);
  --smw-progress-track: rgba(255, 255, 255, 0.28);
  --smw-progress-fill: rgba(255, 255, 255, 0.92);
  --smw-progress-thumb: #ffffff;
  --smw-progress-thumb-border: rgba(0, 0, 0, 0.24);
  --smw-progress-thumb-ring: rgba(255, 255, 255, 0.28);
  position: absolute;
  z-index: 30;
  display: grid;
  align-items: center;
  color: var(--smw-text-primary);
  font-family: var(--smw-font-ui, system-ui, sans-serif);
}

.lyrics-renderer-now-playing {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto;
  align-items: center;
  min-width: 0;
  gap: 12px;
}

.lyrics-renderer-cover-button {
  position: relative;
  display: grid;
  flex: 0 0 52px;
  width: 52px;
  height: 52px;
  place-items: center;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 6px;
  color: var(--smw-text-primary);
  background: transparent;
  cursor: pointer;
}

.lyrics-renderer-cover-collapse-icon {
  opacity: 0;
  transform: translateY(-8px) rotateX(52deg);
  transform-origin: 50% 50%;
  transition:
    opacity 160ms ease,
    transform 240ms cubic-bezier(0.22, 0.76, 0.22, 1);
  transform-style: preserve-3d;
}

.lyrics-renderer-cover-button:hover .lyrics-renderer-cover-collapse-icon,
.lyrics-renderer-cover-button:focus-visible .lyrics-renderer-cover-collapse-icon {
  opacity: 1;
  transform: translateY(0) rotateX(0deg);
}

.lyrics-renderer-track-info {
  display: grid;
  height: 52px;
  box-sizing: border-box;
  align-content: space-between;
  min-width: 0;
  gap: 0;
  padding: 5px 0;
}

.lyrics-renderer-track-info span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.progress-wrapper { display: contents; }
.lyrics-progress-time {
  color: var(--smw-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.lyrics-renderer-track-info span {
  color: var(--smw-text-secondary);
  font-size: 12px;
  line-height: 1.2;
}

@media (max-width: 820px) {
  :deep(.transport),
  :deep(.playback-meta) {
    position: static;
    grid-column: auto;
    transform: none;
  }
}

.lyrics-renderer-player-bar {
  left: max(16px, calc((100% - 820px) / 2));
  right: max(16px, calc((100% - 820px) / 2));
  bottom: 16px;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 4px 10px;
  min-height: 0;
  padding: 5px clamp(16px, 4vw, 40px) 8px;
  border-radius: 50px;
}
.floating-progress {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  grid-column: 1 / -1;
  width: 100%;
  justify-self: center;
}
.floating-progress :deep(.dock-progress-wrap) { position: relative; top: auto; min-width: 0; }
.floating-progress :deep(.dock-progress::-webkit-slider-runnable-track) { height: 4px; }
.floating-progress :deep(.dock-progress::-webkit-slider-thumb) { margin-top: -3px; }
.lyrics-renderer-player-bar .lyrics-renderer-now-playing { grid-template-columns: 40px minmax(0, 1fr); gap: 8px; }
.lyrics-renderer-player-bar .lyrics-renderer-cover-button { width: 40px; height: 40px; border-radius: 8px; background: rgba(255, 255, 255, .1); }
.lyrics-renderer-player-bar .lyrics-renderer-cover-button img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.lyrics-renderer-player-bar .lyrics-renderer-cover-button:hover img,
.lyrics-renderer-player-bar .lyrics-renderer-cover-button:focus-visible img { opacity: .35; }
.lyrics-renderer-player-bar .lyrics-renderer-track-info { height: auto; gap: 3px; padding: 0; }
.lyrics-renderer-player-bar .lyrics-renderer-track-info span:first-child { color: var(--smw-text-primary); font-weight: 650; }
.lyrics-renderer-player-bar :deep(.transport) { position: relative; inset: auto; transform: none; gap: 5px; }
.lyrics-renderer-player-bar :deep(.play-button) {
  width: 44px;
  height: 44px;
  color: rgba(255, 255, 255, .96);
  background: rgba(0, 0, 0, .10);
  box-shadow: inset 0 0 2px 1px rgba(255, 255, 255, .34), inset 0 0 10px 4px rgba(255, 255, 255, .13), 0 10px 30px rgba(0, 0, 0, .18);
}
.lyrics-renderer-player-bar :deep(.playback-meta) { flex-wrap: wrap; gap: 4px; }
.lyrics-renderer-player-bar {
  transition: opacity .34s cubic-bezier(.16, 1, .3, 1), transform .46s cubic-bezier(.16, 1, .3, 1);
}
.lyrics-renderer-player-bar.auto-hidden:not(:has(:focus-visible)) {
  opacity: 0;
  transform: translateY(88px) scale(.972);
  pointer-events: none;
}
.lyrics-renderer-player-bar.auto-hidden:not(:has(:focus-visible)) :deep(*) { pointer-events: none; }
.auto-hide-toggle[aria-pressed=true] {
  background: rgba(255, 255, 255, .14);
  box-shadow: inset 0 0 5px rgba(255, 255, 255, .26);
}
@media (prefers-reduced-motion: reduce) {
  .lyrics-renderer-player-bar { transition: none; }
}
@media (max-width: 760px) {
  .lyrics-renderer-player-bar { grid-template-columns: minmax(0, 1fr) auto; padding-inline: 14px; border-radius: 24px; }
  .lyrics-renderer-player-bar :deep(.playback-meta) { grid-column: 1; justify-content: center; }
}
@media (max-width: 460px) {
  .lyrics-renderer-player-bar { grid-template-columns: minmax(0, 1fr); }
}
</style>
