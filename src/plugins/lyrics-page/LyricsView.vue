<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue';
import { useLyricsActionMenu } from '../../composables/useLyricsActionMenu';
import { useLyricsAssociation } from '../../composables/useLyricsAssociation';
import { useLyricsCover } from '../../composables/useLyricsCover';
import { useLyricsDownload } from '../../composables/useLyricsDownload';
import { useLyricsFullscreen } from '../../composables/useLyricsFullscreen';
import { useLyricsHighlight } from '../../composables/useLyricsHighlight';
import { useLyricsMetadataState } from '../../composables/useLyricsMetadataState';
import { useLyricsSearch } from '../lyrics-search/useLyricsSearch';
import { useLyricsScroll } from '../../composables/useLyricsScroll';
import { useLyricsTrackLoader } from '../../composables/useLyricsTrackLoader';
import { useLyricsViewPanelBindings } from '../../composables/useLyricsViewPanelBindings';
import { useLyricsViewLabels } from '../../composables/useLyricsViewLabels';
import { useLyricsViewInteractions } from '../../composables/useLyricsViewInteractions';
import { useLyricsViewStyle } from '../../composables/useLyricsViewStyle';
import { useLyricsRendererRuntime } from '../../composables/useLyricsRendererRuntime';
import { useLyricsRendererSettings } from '../../composables/useLyricsRendererSettings';
import { useWallpaperEngineBackground, retryWallpaperEngineBackground } from '../../composables/useWallpaperEngineBackground';
import type { LyricsViewEmits, LyricsViewProps } from '../../types/lyricsView';
import type { LyricLine } from '../../types/music';
import type { LyricsRendererContext } from '../../types/lyricsRenderer';
import { usePlayerStore } from '../../stores/player';
import LyricsCollapseButton from './components/LyricsCollapseButton.vue';
import { SlotOutlet } from '../ui-renderer/renderer';
import { trackIdentityKey } from '../../utils/trackKey';
import { useConfiguredBackground } from '../../composables/useBackgroundResource';
import { useArtworkDominantColor } from '../../composables/useArtworkDominantColor';
import { useLyricsParser,useDownloadsService } from '../../plugin-host/ui/context';

import { useLyricsSubtitleTracks } from '../../composables/useLyricsSubtitleTracks';
import { useLyricsAppearance } from '../../composables/useLyricsAppearance';
import { currentLyricsContext } from '../lyrics-renderers/appearanceSession';
import FoliaBackground from '../lyrics-renderers/backgrounds/FoliaBackground.vue';
import { foliaMediaSource } from '../lyrics-renderers/backgrounds/settings';
const appearance=useLyricsAppearance();
onMounted(()=>{void appearance.hydrate().catch(()=>{});});
const props = defineProps<LyricsViewProps>();

const emit = defineEmits<LyricsViewEmits>();

const loadedLyricLines = ref<LyricLine[]>([]);
const rendererVolume = ref(72);
const isLoadingLyrics = ref(false);
const lyricsStageRef = ref<{ lyricsAnchorOffset: () => number | null } | null>(null);
function bindLyricsRenderer(instance: unknown) {
  lyricsStageRef.value = instance as typeof lyricsStageRef.value;
}

const player = usePlayerStore();
const {
  activeRendererConfig,
  activeRendererId,
  hydrateLyricsRendererSettings,
  saveLyricsRendererConfig,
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
const {
  closeFullscreenIfNeeded,
  isFullscreen,
  toggleLyricsFullscreen,
  updateFullscreenState,
} = useLyricsFullscreen();
const lyricFontSize = computed(() => appearance.settings.value.lyricFontSize ?? player.settings.lyricFontSize);

const {
  closeFontMenu,
  closeFontMenuOnOutsidePointer,
  closeLyricSyncControls,
  decreaseLyricFontSize,
  fontMenuLeft,
  fontMenuTop,
  increaseLyricFontSize,
  isFontMenuOpen,
  isLyricSyncOpen,
  lyricTimeOffset,
  openFontMenu,
  openLyricSyncControls,
  shiftLyricTiming,
} = useLyricsActionMenu({
  getFontSize: () => lyricFontSize.value,
  scrollToActiveLyric: () => scrollToActiveLyric(),
  setFontSize: (size) => { void appearance.update({ lyricFontSize: size }).catch(console.warn); },
});
const {
  closeLyricSearchDialog,
  handleLyricSearchResultsScroll,
  isLoadingMorePluginLyrics,
  isSearchDialogOpen,
  isSearchingPluginLyrics,
  lyricProviderTabItems,
  lyricSearchProviderId,
  lyricSearchProviders,
  lyricSearchQuery,
  lyricSearchResults,
  lyricSearchStatus,
  lyricTrackKey,
  openLyricSearchDialog,
  resolvingLyricTrackKey,
  searchPluginLyrics,
  selectLyricSearchProvider,
} = useLyricsSearch({
  defaultQuery: () => [props.activeTrack?.title, props.activeTrack?.artist].filter(Boolean).join(' ').trim(),
  beforeOpen: closeFontMenu,
});
const activeTrackRef = computed(() => props.activeTrack);
const {
  activeArtwork,
  activeLyrics,
  availableLyricFormats,
  downloadableLyricFormats,
  emptyLyricsMessage,
  hasAssociatedLyrics,
  isLyricsPending,
} = useLyricsMetadataState({
  activeTrack: activeTrackRef,
  isLoadingLyrics,
  lines: loadedLyricLines,
  locale: () => player.settings.locale,
  lyricsError: () => props.lyricsError,
  lyricsMetadata: () => props.lyricsMetadata,
  lyricsStatus: () => props.lyricsStatus,
});
const {
  downloadCover,
  downloadLyrics,
  hasDownloadableCover,
  linkedLyricsLabel,
} = useLyricsDownload({
  downloads:useDownloadsService(),
  activeLyricFormats: availableLyricFormats,
  activeLyrics,
  activeTrack: activeTrackRef,
  closeMenu: closeFontMenu,
  onNotify: (message, variant) => emit('notify', message, variant),
  player,
});
const activeTrackIdentityKey = computed(() => trackIdentityKey(props.activeTrack));
const {
  backgroundCoverUrl,
  clearCoverState,
  clearLyricsCoverCache,
  displayCoverUrl,
  handleCoverError,
  prepareTrackCover,
  setArtworkCover,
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
  lyricWordProgress,
} = useLyricsHighlight({
  enabled: computed(() => props.isOpen && Boolean(activeLyricsRenderer.value)),
  currentTime: computed(() => props.currentTime),
  isPlaying: computed(() => props.isPlaying),
  lines: loadedLyricLines,
  lyricTimeOffset,
});
const {
  beginLyricBrowse,
  handleLyricsWheel,
  hideLyricsScrollbar,
  isLyricsListScrolling,
  restoreRealtimeLyrics,
  scrollThumbTop,
  scrollToActiveLyric,
  seekToLyric,
  setLyricsPanelRef,
  syncLyricsToCurrentTime,
  syncScrollThumb,
} = useLyricsScroll({
  activeLyricIndex,
  isLoadingLyrics,
  lines: loadedLyricLines,
  lyricFontSize,
  lyricTimeOffset,
  getAnchorOffset: () => lyricsStageRef.value?.lyricsAnchorOffset() ?? null,
  onSeek: (time) => emit('seek', time),
});
const {
  applyPluginLyrics,
  clearAssociatedLyrics,
} = useLyricsAssociation({
  activeTrack: activeTrackRef,
  clearCoverState,
  closeFontMenu,
  closeLyricSearchDialog,
  lyricSearchStatus,
  lyricTrackKey,
  onLyricsCleared: () => emit('lyricsCleared'),
  onLyricsFound: (...args) => emit('lyricsFound', ...args),
  resolvingLyricTrackKey,
  setArtworkCover,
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
  locale: () => player.settings.locale,
});

useLyricsTrackLoader({
  parser: useLyricsParser(),
  activeArtwork,
  activeLyrics,
  activeTrack: activeTrackRef,
  activeTrackIdentityKey,
  clearCoverState,
  isLoadingLyrics,
  isLyricSyncOpen,
  lyricFormat: computed(() => props.lyricFormat ?? null),
  lines: loadedLyricLines,
  lyricTimeOffset,
  prepareTrackCover,
  syncLyricsToCurrentTime,
});

const { lyricsRendererSearchDialog } = useLyricsViewPanelBindings({
  searchDialog: {
    apply: () => applyPluginLyrics,
    close: () => closeLyricSearchDialog,
    isLoadingMore: () => isLoadingMorePluginLyrics.value,
    isOpen: () => isSearchDialogOpen.value,
    isSearching: () => isSearchingPluginLyrics.value,
    providerId: () => lyricSearchProviderId.value,
    providers: () => lyricSearchProviders.value,
    query: () => lyricSearchQuery.value,
    resolvingTrackKey: () => resolvingLyricTrackKey.value,
    results: () => lyricSearchResults.value,
    scroll: () => handleLyricSearchResultsScroll,
    search: () => searchPluginLyrics,
    selectProvider: () => selectLyricSearchProvider,
    status: () => lyricSearchStatus.value,
    tabItems: () => lyricProviderTabItems.value,
    trackKey: () => lyricTrackKey,
    updateQuery: () => (value) => {
      lyricSearchQuery.value = value;
    },
  },
});

const subtitleTracks=useLyricsSubtitleTracks(activeLyrics);
const lyricsRendererContext = computed<LyricsRendererContext>(() => ({
  appearance:appearance.settings.value,
  subtitleTracks:subtitleTracks.value,
  actionMenu: {
    downloadableLyricFormats: downloadableLyricFormats.value,
    fontSize: lyricFontSize.value,
    hasAssociatedLyrics: hasAssociatedLyrics.value,
    hasDownloadableCover: hasDownloadableCover(),
    hasLinkedLyrics: Boolean(activeLyrics.value?.lyrics.length && props.activeTrack),
    isFullscreen: isFullscreen.value,
    isLyricSyncOpen: isLyricSyncOpen.value,
    isOpen: isFontMenuOpen.value,
    isPlayerDockHidden: props.isPlayerDockHidden,
    left: fontMenuLeft.value,
    linkedLyricsLabel: props.activeTrack ? linkedLyricsLabel(props.activeTrack) : '',
    top: fontMenuTop.value,
    close: closeFontMenu,
    clearAssociatedLyrics,
    closeLyricSync: closeLyricSyncControls,
    decreaseFontSize: decreaseLyricFontSize,
    downloadCover,
    downloadLyrics,
    increaseFontSize: increaseLyricFontSize,
    openLyricSearch: openLyricSearchDialog,
    openLyricSync: openLyricSyncControls,
    openSettings: () => emit('openSettings'),
    toggleFullscreen,
    togglePlayerDock: closeFontMenu,
  },
  searchDialog: lyricsRendererSearchDialog.value,
  lines: loadedLyricLines.value,
  currentTime: props.currentTime,
  isPlaying: props.isPlaying,
  isFavorite: props.isFavorite,
  activeLyricIndex: activeLyricIndex.value,
  lyricTimeOffset: lyricTimeOffset.value,
  fontSize: lyricFontSize.value,
  lyricColor: appearance.settings.value.lyricFontColor ?? player.settings.lyricFontColor,
  useThemeLyricColor: appearance.settings.value.useThemeLyricColor ?? player.settings.useThemeLyricColor,
  coverUrl: displayCoverUrl.value,
  background: rendererBackground.value,
  isLoading: isLyricsPending.value,
  emptyMessage: emptyLyricsMessage.value,
  loadingText: lyricsLoadingLabel.value,
  isPlayerDockHidden: props.isPlayerDockHidden,
  isLyricSyncOpen: isLyricSyncOpen.value,
  isScrolling: isLyricsListScrolling.value,
  scrollThumbTop: scrollThumbTop.value,
  label: lyricsLabel.value,
  title: titleLabel.value,
  artist: artistLabel.value,
  album: albumLabel.value,
  duration: props.activeTrack?.duration ?? null,
  volume: rendererVolume.value,
  config: activeRendererConfig.value,
  lyricWordProgress,
  seek: seekToLyric,
  beginBrowse: beginLyricBrowse,
  coverError: handleCoverError,
  hideScrollbar: hideLyricsScrollbar,
  openSearch: openLyricSearchDialog,
  restoreRealtime: restoreRealtimeLyrics,
  setLyricsPanelRef,
  syncScroll: syncScrollThumb,
  handleWheel: handleLyricsWheel,
  shiftTiming: shiftLyricTiming,
  close: () => emit('close'),
  togglePlayback: () => emit('togglePlayback'),
  playNext: () => emit('playNext'),
  playPrevious: () => emit('playPrevious'),
  toggleFavorite: () => emit('toggleFavorite'),
  seekToTime: (time) => emit('seek', time),
  setVolume: (value) => {
    rendererVolume.value = Math.min(100, Math.max(0, value));
    void player.requirePlayback().setVolume(rendererVolume.value / 100);
  },
  updateConfig: (config) => {
    void saveLyricsRendererConfig(activeRendererId.value, config).catch(error => { player.error = error instanceof Error ? error.message : String(error); });
  },
  openActionMenu,
}));

onUnmounted(()=>{currentLyricsContext.value=null;});
async function syncLyricsAfterOpen() {
  await syncLyricsToCurrentTime();
  requestAnimationFrame(() => {
    void syncLyricsToCurrentTime();
    requestAnimationFrame(() => {
      void syncLyricsToCurrentTime();
    });
  });
}

watch(
  () => props.isOpen,
  (isOpen) => {
    if (!isOpen) return;
    void syncLyricsAfterOpen();
  },
  { flush: 'post' },
);

const {
  closeLyricsView,
  openActionMenu,
  toggleFullscreen,
} = useLyricsViewInteractions({
  clearLyricsCoverCache,
  closeFontMenu,
  closeFontMenuOnOutsidePointer,
  closeFullscreenIfNeeded,
  onClose: () => emit('close'),
  openFontMenu,
  syncLyricsToCurrentTime,
  toggleLyricsFullscreen,
  updateFullscreenState,
});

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
    <SlotOutlet name="lyrics.search" :context="lyricsRendererSearchDialog" />
    <SlotOutlet name="lyrics.renderer"
      :view-ref="bindLyricsRenderer"
      v-if="activeLyricsRenderer"
      :slot-props="{ context: lyricsRendererContext, plugin: activeLyricsRenderer, playerDockController: props.playerDockController, onError: handleRendererError }"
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
  font-size: 13px;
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

