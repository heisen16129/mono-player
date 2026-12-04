<script setup lang="ts">
import { loadSettingsGroups, readSetting } from '../../plugin-host/ui/featureSettings';
import { computed, ref, watch, onMounted, onUnmounted } from 'vue';
import { useLyricsCover } from './composables/useLyricsCover';
import { useLyricsPageActions } from './useActions';
import { useLyricsHighlight } from '../lyrics-renderers/composables/useLyricsHighlight';
import { useLyricsMetadataState } from './composables/useLyricsMetadataState';
import { useLyricsTrackLoader } from './composables/useLyricsTrackLoader';
import { useLyricsViewLabels } from './composables/useLyricsViewLabels';
import { useLyricsViewStyle } from './composables/useLyricsViewStyle';
import { useLyricsRendererRuntime } from './composables/useLyricsRendererRuntime';
import { useLyricsRendererSettings } from '../lyrics-renderers/useSettings';
import { useWallpaperEngineBackground, retryWallpaperEngineBackground } from './composables/useWallpaperEngineBackground';
import type { LyricsViewEmits, LyricsViewProps } from './types/lyricsView';
import type { LyricLine } from '../../types/music';
import type { LyricsRendererContext } from '../lyrics-renderers/types/lyricsRenderer';
import LyricsCollapseButton from './components/LyricsCollapseButton.vue';
import { SlotOutlet } from '../ui-slots/renderer';
import { trackIdentityKey } from '../track-info/utils/identity';
import { useConfiguredBackground } from '../../composables/useBackgroundResource';
import { useArtworkDominantColor } from '../../composables/useArtworkDominantColor';
import { useLyricsParser } from '../../plugin-host/ui/context';

import { useLyricsSubtitleTracks } from './composables/useLyricsSubtitleTracks';
import { useLyricsAppearance } from '../lyrics-renderers/composables/useLyricsAppearance';
import { currentLyricsContext } from '../lyrics-renderers/appearanceSession';
import FoliaBackground from '../lyrics-renderers/backgrounds/FoliaBackground.vue';
import { foliaMediaSource } from '../lyrics-renderers/backgrounds/settings';
const appearance=useLyricsAppearance();
onMounted(()=>{
  void appearance.hydrate().catch(()=>{});
  void loadSettingsGroups(['mono.lyrics-page-ui', 'mono.background-media']).catch(console.warn);
});
const props = defineProps<LyricsViewProps>();

const emit = defineEmits<LyricsViewEmits>();

const loadedLyricLines = ref<LyricLine[]>([]);
const isLoadingLyrics = ref(false);
const {
  activeRendererConfig,
  activeRendererId,
  hydrateLyricsRendererSettings,
} = useLyricsRendererSettings();
const {
  activePlugin: activeLyricsRenderer,
  handleRendererError,
} = useLyricsRendererRuntime(activeRendererId);
const rendererOwnsSurface = computed(() => Boolean(activeLyricsRenderer.value?.ownsSurface));
const configuredBackground = computed(() => appearance.mediaFor(appearance.settings.value.backgroundMode));
const foliaSource = computed(() => foliaMediaSource(appearance.settings.value.backgroundMode, appearance.settings.value.backgrounds, configuredBackground.value.wallpaperProjectId));
const usesFoliaBackground = computed(() => !foliaSource.value);
const lyricsBackgroundSettings = computed(() => foliaSource.value
  ? { ...configuredBackground.value, source: foliaSource.value }
  : configuredBackground.value);
const wallpaperEngine = useWallpaperEngineBackground(lyricsBackgroundSettings, computed(() => props.isOpen && !appearance.usesPluginBackground.value && !usesFoliaBackground.value));
const backgroundResourceSlot = computed(() => {
  if (!props.isOpen) return null;
  const background = lyricsBackgroundSettings.value;
  if (background.source === 'media') return background.mediaPath ? 'media' as const : null;
  if (background.source !== 'wallpaper') return null;
  if (background.wallpaperProjectType === 'scene') return !wallpaperEngine.sceneActive.value && background.wallpaperPreviewPath ? 'wallpaperPreview' as const : null;
  return background.wallpaperMediaPath || background.wallpaperPreviewPath ? 'wallpaperMedia' as const : null;
});
const backgroundResource = useConfiguredBackground(() => backgroundResourceSlot.value, () => {
  const background = lyricsBackgroundSettings.value;
  return backgroundResourceSlot.value === 'media' ? background.mediaPath
    : backgroundResourceSlot.value === 'wallpaperPreview' ? background.wallpaperPreviewPath
    : background.wallpaperMediaPath || background.wallpaperPreviewPath;
}, appearance.whenSaved, undefined, () => appearance.mediaProfile(appearance.settings.value.backgroundMode));
const rendererBackground = computed(() => {
  const background = lyricsBackgroundSettings.value;
  const waitingForScene = background.source === 'wallpaper' && background.wallpaperProjectType === 'scene'
    && !wallpaperEngine.sceneActive.value;
  const mediaUrl = backgroundResource.url.value;
  return {
    source: background.source,
    color: background.colorMode === 'cover'
      ? (background.coverColor || coverDominantColor.value || background.color)
      : background.color,
    mediaUrl: mediaUrl || null,
    mediaKind: background.source === 'wallpaper'
      ? (background.wallpaperProjectType === 'video' ? 'video' : 'image')
      : background.mediaKind,
    wallpaperProjectType: waitingForScene ? 'preview' : background.wallpaperProjectType,
    wallpaperFrameUrl: wallpaperEngine.frameUrl.value,
    opacity: background.opacity,
    blur: background.source === 'wallpaper' ? 0 : background.blur,
    monetTuning: (background.source === 'wallpaper' || background.source === 'color')
      && appearance.settings.value.backgroundMode === 'monet' ? appearance.settings.value.backgrounds.monet : undefined,
    nomandTuning: foliaSource.value && appearance.settings.value.backgroundMode === 'nomand'
      ? appearance.settings.value.backgrounds.nomand : undefined,
    windowOpacity: background.windowOpacity,
    positionX: background.positionX,
    positionY: background.positionY,
    scale: background.scale,
  };
});
void hydrateLyricsRendererSettings();
const {closeFullscreenIfNeeded,isLyricSyncOpen,lyricTimeOffset}=useLyricsPageActions();
const lyricFontSize = computed(() => appearance.settings.value.lyricFontSize ?? readSetting('lyricFontSize'));
async function closeLyricsView(){await closeFullscreenIfNeeded();emit('close');}
const activeTrackRef = computed(() => props.activeTrack);
const {
  activeArtwork,
  activeLyrics,
  emptyLyricsMessage,
  isLyricsPending,
} = useLyricsMetadataState({
  activeTrack: activeTrackRef,
  isLoadingLyrics,
  lines: loadedLyricLines,
  locale: () => readSetting('locale'),
  lyricsError: () => props.lyricsError,
  lyricsMetadata: () => props.lyricsMetadata,
  lyricsStatus: () => props.lyricsStatus,
});
const activeTrackIdentityKey = computed(() => trackIdentityKey(props.activeTrack));
const {
  backgroundCoverUrl,
  displayCoverUrl,
} = useLyricsCover({
  activeArtwork,
  trackId: computed(() => props.activeTrack?.id),
  coverVersion: computed(() => props.activeTrack?.coverVersion),
});
const coverDominantColor = useArtworkDominantColor(
  () => displayCoverUrl.value,
  () => lyricsBackgroundSettings.value.source === 'color'
    && lyricsBackgroundSettings.value.colorMode === 'cover'
    && !lyricsBackgroundSettings.value.coverColor,
);

const {
  activeLyricIndex,
} = useLyricsHighlight({
  enabled: computed(() => props.isOpen && Boolean(activeLyricsRenderer.value)),
  currentTime: computed(() => props.currentTime),
  isPlaying: computed(() => props.isPlaying),
  lines: loadedLyricLines,
  lyricTimeOffset,
});
const { lyricsViewStyle } = useLyricsViewStyle({
  backgroundCoverUrl,
  lyricFontSize,
});
const {
  albumLabel,
  artistLabel,
  closeLabel,
  lyricsLabel,
  lyricsLoadingLabel,
  titleLabel,
} = useLyricsViewLabels({
  activeTrack: activeTrackRef,
  locale: () => readSetting('locale'),
});

useLyricsTrackLoader({
  parser: useLyricsParser(),
  activeArtwork,
  activeLyrics,
  activeTrack: activeTrackRef,
  activeTrackIdentityKey,
  isLoadingLyrics,
  isLyricSyncOpen,
  lyricFormat: computed(() => props.lyricFormat ?? null),
  lines: loadedLyricLines,
  lyricTimeOffset,
});

const subtitleTracks=useLyricsSubtitleTracks(activeLyrics);
const lyricsRendererContext = computed<LyricsRendererContext>(() => ({
  appearance:appearance.settings.value,
  subtitleTracks:subtitleTracks.value,
  isOpen:props.isOpen,
  lines: props.lyricsStatus === 'loading' ? [] : loadedLyricLines.value,
  currentTime: props.currentTime,
  isPlaying: props.isPlaying,
  isFavorite: props.isFavorite,
  activeLyricIndex: activeLyricIndex.value,
  lyricTimeOffset: lyricTimeOffset.value,
  fontSize: lyricFontSize.value,
  lyricColor: appearance.settings.value.lyricFontColor ?? readSetting('lyricFontColor'),
  useThemeLyricColor: appearance.settings.value.useThemeLyricColor ?? readSetting('useThemeLyricColor'),
  coverUrl: displayCoverUrl.value,
  background: rendererBackground.value,
  isLoading: isLyricsPending.value,
  emptyMessage: emptyLyricsMessage.value,
  loadingText: lyricsLoadingLabel.value,
  isPlayerDockHidden: props.isPlayerDockHidden,
  isLyricSyncOpen: isLyricSyncOpen.value,
  label: lyricsLabel.value,
  title: titleLabel.value,
  artist: artistLabel.value,
  album: albumLabel.value,
  duration: props.activeTrack?.duration ?? null,
  config: activeRendererConfig.value,

}));

onUnmounted(()=>{currentLyricsContext.value=null;void closeFullscreenIfNeeded();});
watch(lyricsRendererContext,context=>{currentLyricsContext.value=context;},{immediate:true});
</script>

<template>
  <section
    class="lyrics-view"
    :class="{
      'has-cover-background': backgroundCoverUrl,
      'shared-lyrics-background': !appearance.usesPluginBackground.value && usesFoliaBackground,
      'renderer-owns-surface': rendererOwnsSurface,
      'native-wallpaper-scene': rendererBackground.source === 'wallpaper' && rendererBackground.wallpaperProjectType === 'scene',
    }"
    :style="{...lyricsViewStyle,...appearance.style.value,'--lyrics-font-size':`${lyricFontSize*appearance.settings.value.fontScale}px`}"
  >
    <FoliaBackground
      v-if="!appearance.usesPluginBackground.value && usesFoliaBackground"
      class="lyrics-background-host"
      :in-player="true"
      :settings="appearance.settings.value"
      :cover-url="displayCoverUrl"
      :paused="!props.isPlaying"
    />
    <div class="lyrics-collapse-slot">
      <LyricsCollapseButton :label="closeLabel" @close="closeLyricsView" />
    </div>
    <div v-if="wallpaperEngine.error.value" class="wallpaper-error" role="alert">
      <span>{{ wallpaperEngine.error.value }}</span>
      <button type="button" @click="retryWallpaperEngineBackground">重试</button>
    </div>
    <SlotOutlet name="lyrics.renderer"
      v-if="activeLyricsRenderer"
      :slot-props="{ context: lyricsRendererContext, plugin: activeLyricsRenderer, onError: handleRendererError }"
    />
    <p v-else class="lyrics-renderer-unavailable" role="status">暂无可用的歌词渲染器</p>

  </section>
</template>

<style scoped>
:deep(.lyrics-stage-panel){opacity:var(--lyrics-text-opacity,1)}:deep(.lyrics-renderer-layer){font-family:var(--lyrics-font-family,inherit)}
.lyrics-renderer-unavailable {
  align-self: center;
  justify-self: center;
  color: var(--smw-text-muted);
}
.wallpaper-error {
  position: absolute;
  z-index: 100;
  top: 56px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: calc(100% - 48px);
  padding: 10px 14px;
  border-radius: 6px;
  background: var(--smw-bg-panel);
  color: var(--smw-text-body);
  font: var(--smw-font-caption);
}
.wallpaper-error button { flex-shrink: 0; cursor: pointer; }
.wallpaper-error span { min-width: 0; overflow-wrap: anywhere; }
.lyrics-view {
  position: relative;
  grid-row: 1;
  --lyrics-view-padding-x: clamp(28px, 5vw, 72px);
  --lyrics-view-padding-top: 18px;
  min-height: 0;
  overflow: hidden;
  padding: var(--lyrics-view-padding-top) var(--lyrics-view-padding-x) 8px;
  background: var(--smw-lyrics-bg, var(--smw-bg-canvas));
}

.lyrics-view.has-cover-background {
  background-image: var(--lyrics-cover-bg);
  background-position: center;
  background-size: cover;
}

.lyrics-view::before,
.lyrics-view::after {
  position: absolute;
  inset: 0;
  content: "";
  pointer-events: none;
}

.lyrics-view::before {
  inset: -18px;
  background-image: var(--lyrics-cover-bg);
  background-position: center;
  background-size: cover;
  filter: blur(16px) saturate(0.82) brightness(1.02);
  opacity: 0;
  transform: scale(1.02);
}

.lyrics-view.has-cover-background::before {
  opacity: 1;
}

.lyrics-view::after {
  background:
    linear-gradient(
      90deg,
      color-mix(in srgb, var(--smw-lyrics-bg) 82%, transparent) 0%,
      color-mix(in srgb, var(--smw-lyrics-bg) 68%, transparent) 48%,
      color-mix(in srgb, var(--smw-lyrics-bg) 88%, transparent) 100%
    ),
    linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.54) 0%,
      color-mix(in srgb, var(--smw-lyrics-bg) 24%, transparent) 56%,
      color-mix(in srgb, var(--smw-lyrics-bg) 42%, transparent) 100%
  );
  opacity: 0;
}

.lyrics-view.has-cover-background::after {
  opacity: 0.82;
}

.lyrics-view.renderer-owns-surface {
  padding: 0;
  background: transparent;
}

.lyrics-view.native-wallpaper-scene {
  background: transparent;
}

.lyrics-view.shared-lyrics-background :deep(.lyrics-background-layer) {
  visibility: hidden;
}

.lyrics-view.shared-lyrics-background :deep(.lyrics-renderer-surface) {
  background: transparent !important;
}

.lyrics-view.renderer-owns-surface::before,
.lyrics-view.renderer-owns-surface::after {
  display: none;
}

.lyrics-view > *:not(.lyrics-background-host):not(.lyrics-collapse-slot):not(.wallpaper-error) {
  position: relative;
  z-index: 1;
}

.lyrics-view > :deep(.lyrics-background-host) {
  z-index: 0;
}

.lyrics-collapse-slot {
  position: absolute;
  inset: 16px 0 auto;
  z-index: 30;
  width: 100%;
  pointer-events: none;
}


</style>

