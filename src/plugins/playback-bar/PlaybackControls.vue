<script setup lang="ts">
import { readSetting, saveSetting } from '../../plugin-host/ui/featureSettings';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import { usePlaybackControls } from '../playback/useControls';
import { usePluginService } from '../remote-client/useService';
import type {} from '../lyrics-page-ui';
import { computed } from 'vue';
import { useArtworkResource } from '../../composables/useArtworkResource';
import { decodeArtwork } from '../track-cover/services/decodeArtwork';
import { ChevronsDown } from '@lucide/vue';
import { SlotOutlet } from '../ui-slots/renderer';
import PlaybackMetaControls from './components/PlaybackMetaControls.vue';
import PlaybackProgressBar from './components/PlaybackProgressBar.vue';
import TransportControls from './components/TransportControls.vue';
import PlaybackGlass from './components/PlaybackGlass.vue';
import { usePlayerStore } from '../../stores/player';

defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{
  scene: 'dock' | 'lyrics';
  label?: string;
  showProgress?: boolean;
  progressOnly?: boolean;
  autoHidden?: boolean;
  setHovered?: (hovered: boolean) => void;
}>(), { showProgress: true, progressOnly: false });
const player = usePlayerStore();
const displayModes = [
  { id: 'always', label: '始终显示' },
  { id: 'hover-tools', label: '下栏常显，上栏悬停显示' },
  { id: 'hidden', label: '隐藏播放栏' },
];
const displayModeLabel = computed(() => displayModes.find(item => item.id === readSetting('lyricsDockMode'))?.label ?? '');
function cycleDisplayMode() {
  const modes = ['always', 'hover-tools', 'hidden'] as const;
  const index = modes.indexOf(readSetting('lyricsDockMode'));
  saveSetting('lyricsDockMode', modes[(index + 1) % modes.length]);
}
const {activeTrack}=usePlaybackTrack(),{isAudioPlaying,playbackTime}=usePlaybackClock();
const playback=usePlaybackControls(()=>activeTrack.value,()=>isAudioPlaying.value),presentation=usePluginService('mono.lyrics-page-ui.presentation');
const { url: coverUrl, fail: handleCoverError } = useArtworkResource(
  () => activeTrack.value?.associatedArtwork || activeTrack.value?.artwork,
  () => activeTrack.value?.coverVersion,
  () => activeTrack.value?.id,
  () => props.scene === 'lyrics',
  () => true,
  decodeArtwork,
);
const transport=computed(()=>({activeTrack:activeTrack.value,isFavorite:player.isFavorite(activeTrack.value),isPlaying:isAudioPlaying.value,locale:readSetting('locale')}));
const actionProps=computed(()=>({track:activeTrack.value,isPlaying:isAudioPlaying.value,locale:readSetting('locale'),scene:props.scene}));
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
    :label="label || activeTrack?.title || ''"
  />
  <component v-else :is="scene === 'lyrics' ? 'footer' : 'div'"
    :class="[scene === 'lyrics' ? 'lyrics-renderer-player-bar' : 'playback-controls-dock', { 'auto-hidden': autoHidden, 'tools-always-visible': readSetting('lyricsDockMode') === 'always' }]"
    @pointerenter="setHovered?.(true)" @pointerleave="setHovered?.(false)">
    <PlaybackGlass v-if="scene === 'lyrics'" />
    <div v-if="showProgress" :class="scene === 'lyrics' ? 'floating-progress' : 'progress-wrapper'">
      <span v-if="scene === 'lyrics'" class="lyrics-progress-time">{{ formatTime(playbackTime) }}</span>
      <PlaybackProgressBar
            :label="label || activeTrack?.title || ''"
      />
      <span v-if="scene === 'lyrics'" class="lyrics-progress-time">{{ formatTime(activeTrack?.duration) }}</span>
    </div>
    <div v-if="scene === 'lyrics'" class="lyrics-renderer-now-playing">
      <button class="lyrics-renderer-cover-button" type="button" aria-label="收起歌词页" @click="presentation?.close()">
        <img v-if="coverUrl" :src="coverUrl" alt="" @error="handleCoverError">
        <ChevronsDown class="lyrics-renderer-cover-collapse-icon" :size="24" />
      </button>
      <div class="lyrics-renderer-track-info"><span>{{ activeTrack?.title }}</span><span>{{ activeTrack?.artist?.join(' / ') }}</span></div>
    </div>
    <TransportControls
      v-bind="transport"
      @toggle-playback="playback.toggle"
    />
    <div v-if="scene === 'lyrics'" class="lyrics-lower-actions">
      <button class="icon-button dock-display-toggle" type="button"
        :title="`播放栏：${displayModeLabel}（点击切换）`" :aria-label="`播放栏：${displayModeLabel}，点击切换模式`"
        @click="cycleDisplayMode">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path v-if="readSetting('lyricsDockMode') === 'always'" d="M7 15.5h10" />
          <path v-else-if="readSetting('lyricsDockMode') === 'hover-tools'" d="M7 15.5h10" stroke-dasharray="1.5 2.75" />
        </svg>
      </button>
      <SlotOutlet name="player.secondary-actions" :slot-props="actionProps" />
    </div>
    <PlaybackMetaControls :class="{ 'lyrics-tools': scene === 'lyrics' }">
      <PlaybackGlass v-if="scene === 'lyrics'" />

      <SlotOutlet name="player.actions" :slot-props="actionProps" />
      <SlotOutlet v-if="scene === 'dock'" name="player.secondary-actions" :slot-props="actionProps" />
    </PlaybackMetaControls>
  </component>
</template>

<style scoped>
.playback-controls-dock { display: contents; }
.lyrics-lower-actions { display: flex; align-items: center; justify-content: end; gap: 6px; grid-column: 3; grid-row: 2; min-width: 0; padding-right: 4px; height: 38px; }
.lyrics-lower-actions :deep(.icon-button) { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; flex: 0 0 28px; width: 28px; min-width: 28px; height: 28px; min-height: 28px; margin: 0; padding: 0; border: 0; border-radius: 6px; color: var(--smw-text-body); line-height: 0; }
.lyrics-lower-actions :deep(.icon-button svg) { width: 18px; height: 18px; stroke-width: 2; }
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
  font-family: var(--smw-font-sans);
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
  font: var(--smw-font-caption);
}

.progress-wrapper { display: contents; }
.lyrics-progress-time {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.lyrics-renderer-track-info span {
  color: var(--smw-text-secondary);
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
  left: max(16px, calc((100% - 480px) / 2));
  right: max(16px, calc((100% - 480px) / 2));
  bottom: 16px;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 2px 8px;
  min-height: 0;
  padding: 3px 16px 6px;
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
.lyrics-renderer-player-bar .lyrics-renderer-now-playing { grid-template-columns: 34px minmax(0, 1fr); gap: 6px; }
.lyrics-renderer-player-bar .lyrics-renderer-cover-button { width: 34px; height: 34px; border-radius: 7px; background: rgba(255, 255, 255, .1); }
.lyrics-renderer-player-bar .lyrics-renderer-cover-button img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.lyrics-renderer-player-bar .lyrics-renderer-cover-button:hover img,
.lyrics-renderer-player-bar .lyrics-renderer-cover-button:focus-visible img { opacity: .35; }
.lyrics-renderer-player-bar .lyrics-renderer-track-info { height: auto; gap: 3px; padding: 0; }
.lyrics-renderer-player-bar .lyrics-renderer-track-info span:first-child { color: var(--smw-text-primary); font: var(--smw-font-nav); }
.lyrics-renderer-player-bar :deep(.transport) { position: relative; inset: auto; transform: none; gap: 3px; }
.lyrics-renderer-player-bar :deep(.play-button) {
  width: 38px;
  height: 38px;
  color: rgba(255, 255, 255, .96);
  background: rgba(0, 0, 0, .10);
  box-shadow: inset 0 0 2px 1px rgba(255, 255, 255, .34), inset 0 0 10px 4px rgba(255, 255, 255, .13), 0 10px 30px rgba(0, 0, 0, .18);
}
.lyrics-renderer-player-bar :deep(.playback-meta.lyrics-tools) {
  position: absolute;
  grid-column: auto;
  grid-row: auto;
  top: auto;
  right: auto;
  left: 50%;
  bottom: calc(100% + 12px);
  transform: translateX(-50%);
  display: flex;
  flex-wrap: nowrap;
  justify-content: center;
  gap: 6px;
  width: max-content;
  max-width: calc(100vw - 40px);
  box-sizing: border-box;
  padding: 8px 12px;
  isolation: isolate;
  border: 0;
  border-radius: 24px;
  background: transparent;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 160ms ease, visibility 160ms ease;
}
.lyrics-renderer-player-bar.tools-always-visible :deep(.playback-meta.lyrics-tools),
.lyrics-renderer-player-bar:hover :deep(.playback-meta.lyrics-tools),
.lyrics-renderer-player-bar:focus-within :deep(.playback-meta.lyrics-tools),
.lyrics-renderer-player-bar:has([data-lyrics-sync-open]) :deep(.playback-meta.lyrics-tools) {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}
.lyrics-renderer-player-bar :deep(.lyrics-tools)::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 100%;
  height: 12px;
}
.lyrics-renderer-player-bar {
  transition: opacity .34s cubic-bezier(.16, 1, .3, 1), transform .46s cubic-bezier(.16, 1, .3, 1);
}
.lyrics-renderer-player-bar.auto-hidden:not(:has(:focus-visible, [data-lyrics-sync-open])) {
  opacity: 0;
  transform: translateY(88px) scale(.972);
  pointer-events: none;
}
.lyrics-renderer-player-bar.auto-hidden:not(:has(:focus-visible, [data-lyrics-sync-open])) :deep(*) { pointer-events: none; }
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
