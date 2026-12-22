<script setup lang="ts">
import { LyricsHostBackgroundOutlet } from '../lyrics-background/outlet';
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
import { queueSourceKey } from '../playback/utils/queueSource';
import { lyricsRendererOwner } from '../lyrics-renderers/registry';
import { useWallpaperEngineBackground } from './composables/useWallpaperEngineBackground';
import { useWallpaperEngineWeb } from './composables/useWallpaperEngineWeb';
import type { LyricsViewEmits, LyricsViewProps } from './types/lyricsView';
import type { LyricLine } from '../../types/music';
import type { LyricsRendererContext } from '../lyrics-renderers/types/lyricsRenderer';
import LyricsEffectsOutlet from './components/LyricsEffectsOutlet.vue';
import LyricsCollapseButton from './components/LyricsCollapseButton.vue';
import LyricsFallbackText from './components/LyricsFallbackText.vue';
import ThemeBackground from '../ui-layout/components/ThemeBackground.vue';
import { SlotOutlet } from '../ui-slots/renderer';
import { trackIdentityKey } from '../track-info/utils/identity';
import { useConfiguredBackground } from '../../composables/useBackgroundResource';
import { useArtworkDominantColor } from '../../composables/useArtworkDominantColor';
import { useLyricsParser } from '../../plugin-host/ui/context';

import { useLyricsSubtitleTracks } from './composables/useLyricsSubtitleTracks';
import { followsHomeLyricsBackground, lyricsAppearanceResolved, useLyricsAppearance } from '../lyrics-renderers/composables/useLyricsAppearance';
import { currentLyricsContext } from '../lyrics-renderers/appearanceSession';
import { foliaMediaSource } from '../lyrics-renderers/backgrounds/settings';
import { lyricsBackgroundState } from '../lyrics-renderers/lyricsBackgroundState';
const appearance=useLyricsAppearance();
const props = defineProps<LyricsViewProps>();
const isPresenting = computed(() => props.isOpen || props.isClosing);
const showWallLyrics = computed(() => Boolean(props.backgroundOnly && props.backdrop?.wallLyrics));
const backgroundVisible = computed(() => isPresenting.value || props.backgroundOnly);
const backgroundSettingsReady = ref(false);

const emit = defineEmits<LyricsViewEmits>();

const emptyLyricLines: LyricLine[] = [];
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
const backgroundState = computed(() => lyricsBackgroundState(appearance.settings.value, configuredBackground.value.wallpaperProjectId));
const foliaSource = computed(() => foliaMediaSource(appearance.settings.value.backgroundMode, appearance.settings.value.backgrounds, configuredBackground.value.wallpaperProjectId));
const useStyledBackground = computed(() => !foliaSource.value);
const lyricsBackgroundSettings = computed(() => foliaSource.value
  ? { ...configuredBackground.value, source: foliaSource.value }
  : configuredBackground.value);
const usesLyricsBackground = computed(() => {
  if (!lyricsAppearanceResolved.value || followsHomeLyricsBackground.value) return false;
  const background = lyricsBackgroundSettings.value;
  const externalWallpaper = background.source === 'wallpaper'
    && (background.wallpaperProjectType === 'scene' || background.wallpaperProjectType === 'web');
  return backgroundVisible.value || (!externalWallpaper && appearance.settings.value.backgroundMode !== 'url');
});
const wallpaperEngine = useWallpaperEngineBackground(lyricsBackgroundSettings, computed(() => usesLyricsBackground.value && !appearance.usesPluginBackground.value && !useStyledBackground.value));
const webWallpaper = useWallpaperEngineWeb(() => {
  const background = lyricsBackgroundSettings.value;
  return usesLyricsBackground.value && backgroundSettingsReady.value && !appearance.usesPluginBackground.value && !useStyledBackground.value
    && background.source === 'wallpaper' && background.wallpaperProjectType === 'web' && background.wallpaperProjectId
    ? { projectId: background.wallpaperProjectId, manualRoot: background.wallpaperRoot || null } : null;
});
const activeWebWallpaper = webWallpaper.current;
const webReady = computed(() => webWallpaper.phase.value === 'ready');
const holdBackground = computed(() => !backgroundSettingsReady.value || webWallpaper.phase.value === 'loading');

const backgroundResourceSlot = computed(() => {
  if (!usesLyricsBackground.value || holdBackground.value) return null;
  const background = lyricsBackgroundSettings.value;
  if (background.source === 'media') return background.mediaPath ? 'media' as const : null;
  if (background.source !== 'wallpaper') return null;
  if (background.wallpaperProjectType === 'web' && webReady.value) return null;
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
onMounted(async () => {
  const style = hydrateLyricsRendererSettings().catch(console.warn).then(() => appearance.hydrate());
  await Promise.allSettled([style, loadSettingsGroups(['mono.lyrics-page-ui', 'mono.background-media'])]);
  backgroundSettingsReady.value = true;
});
const { service: lyricsActions, closeFullscreenIfNeeded, isLyricSyncOpen, lyricTimeOffset,
  wallpaperInteractive: webInteractive } = useLyricsPageActions();
watch([() => props.isOpen, webInteractive], ([open, interactive]) => {
  if (!open || interactive) isLyricSyncOpen.value = false;
});
watch([lyricsActions, () => props.isOpen && webReady.value], ([actions, ready], _, cleanup) => {
  actions?.setWallpaperAvailable(ready);
  cleanup(() => actions?.setWallpaperAvailable(false));
}, { immediate: true, flush: 'sync' });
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
  () => usesLyricsBackground.value && lyricsBackgroundSettings.value.source === 'color'
    && lyricsBackgroundSettings.value.colorMode === 'cover'
    && !lyricsBackgroundSettings.value.coverColor,
);

const {
  activeLyricIndex,
} = useLyricsHighlight({
  enabled: computed(() => props.isOpen || showWallLyrics.value),
  currentTime: computed(() => props.currentTime),
  isPlaying: computed(() => props.isPlaying),
  lines: loadedLyricLines,
  lyricTimeOffset,
});
const { lyricsViewStyle } = useLyricsViewStyle({
  palette: () => props.palette,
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
  activeLyrics,
  activeTrackIdentityKey,
  isLoadingLyrics,
  isLyricSyncOpen,
  lyricFormat: computed(() => props.lyricFormat ?? null),
  lines: loadedLyricLines,
  lyricTimeOffset,
});

const subtitleTracks=useLyricsSubtitleTracks(activeLyrics,activeTrackIdentityKey);
const rendererDrawsBackground = computed(() => !holdBackground.value && props.lyricsStatus !== 'loading'
  && loadedLyricLines.value.some(line => line.time !== null)
  && !!activeLyricsRenderer.value?.ownsConfiguredBackground?.(backgroundState.value));
const lyricsRendererContext = computed<LyricsRendererContext>(() => ({
  palette: props.palette,
  appearance:appearance.settings.value,
  subtitleTracks:subtitleTracks.value,
  isOpen:props.isOpen || showWallLyrics.value,
  backgroundOnly:props.backgroundOnly,
  lines: props.lyricsStatus === 'loading' ? emptyLyricLines : loadedLyricLines.value,
  currentTime: props.currentTime,
  playbackSpeed: props.playbackSpeed,
  isPlaying: props.isPlaying,
  isFavorite: props.isFavorite,
  activeLyricIndex: activeLyricIndex.value,
  lyricTimeOffset: lyricTimeOffset.value,
  fontSize: lyricFontSize.value,
  lyricColor: props.palette.base,
  lyricHighlightColor: props.palette.highlight,
  lyricGlowColor: props.palette.glow,
  useThemeLyricColor: appearance.settings.value.useThemeLyricColor ?? readSetting('useThemeLyricColor'),
  coverUrl: displayCoverUrl.value,
  background: rendererBackground.value,
  backgroundState: backgroundState.value,
  trackKey: activeTrackIdentityKey.value,
  trackSource: props.activeTrack ? queueSourceKey(props.activeTrack) || undefined : undefined,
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
    :class="{ 'renderer-owns-surface': rendererOwnsSurface, 'web-wallpaper-editing': webInteractive,
      'lyrics-view-background-only': backgroundOnly,
      'lyrics-view-background-home': backgroundOnly && !usesLyricsBackground,
      'lyrics-view-background-blur': backgroundOnly && backdrop?.blur }"
    :inert="backgroundOnly || undefined" :aria-hidden="backgroundOnly || undefined"
    :style="{...lyricsViewStyle,...appearance.style.value,'--lyrics-font-size':`${lyricFontSize*appearance.settings.value.fontScale}px`}"
  >
    <div v-if="moveBackground !== false && (followsHomeLyricsBackground || (isPresenting && !usesLyricsBackground))" class="lyrics-theme-background">
      <ThemeBackground :live="isPresenting" />
    </div>
    <div v-else-if="usesLyricsBackground" class="lyrics-background-surface"
      :class="{
        'has-cover-background': backgroundCoverUrl,
        'renderer-owns-surface': rendererOwnsSurface,
        'web-wallpaper-ready': webReady,
        'lyrics-background-loading': holdBackground,
        'native-wallpaper-scene': rendererBackground.source === 'wallpaper' && rendererBackground.wallpaperProjectType === 'scene',
      }">
      <LyricsHostBackgroundOutlet
        :plugin="appearance.usesPluginBackground.value || rendererDrawsBackground"
        :background="rendererBackground"
        :settings="appearance.settings.value"
        :cover-url="displayCoverUrl"
        :paused="!props.isPlaying || !backgroundVisible"
        :suspended="!backgroundVisible"
        :use-styled-background="useStyledBackground"
        :loading="holdBackground"
        :web-session="activeWebWallpaper"
        :on-web-ready="webWallpaper.ready"
        :on-web-failed="webWallpaper.fail"
        :web-ready="webReady"
        :interactive="webInteractive"
      />
    </div>
    <div v-if="isPresenting" v-show="!webInteractive" class="lyrics-effects" inert>
      <LyricsEffectsOutlet />
    </div>
    <div v-if="!backgroundOnly" class="lyrics-collapse-slot">
      <LyricsCollapseButton :label="closeLabel" @close="closeLyricsView" />
    </div>
    <div v-if="!backgroundOnly || showWallLyrics" v-show="!webInteractive" class="lyrics-overlay">
    <SlotOutlet name="lyrics.renderer"
      v-if="activeLyricsRenderer && (isPresenting || showWallLyrics || !lyricsRendererOwner(activeLyricsRenderer))"
      :slot-props="{ context: lyricsRendererContext, plugin: activeLyricsRenderer, selectedRendererId: activeRendererId,
        isVisible: (props.isOpen || showWallLyrics) && !webInteractive, onError: handleRendererError }"
    >
      <template #default><LyricsFallbackText v-if="isPresenting || showWallLyrics" :context="lyricsRendererContext" /></template>
    </SlotOutlet>
    <LyricsFallbackText v-else-if="isPresenting || showWallLyrics" :context="lyricsRendererContext" />
    </div>
  </section>
</template>

<style scoped>
:deep(.lyrics-stage-panel){opacity:var(--lyrics-text-opacity,1)}:deep(.lyrics-renderer-layer){font-family:var(--lyrics-font-family,inherit)}
.lyrics-view {
  position: relative;
  grid-row: 1;
  --lyrics-view-padding-x: clamp(28px, 5vw, 72px);
  --lyrics-view-padding-top: 18px;
  min-height: 0;
  overflow: hidden;
  padding: var(--lyrics-view-padding-top) var(--lyrics-view-padding-x) 8px;
}

.lyrics-view.renderer-owns-surface { padding: 0; }
.lyrics-view.web-wallpaper-editing { pointer-events: none; }
.lyrics-view.lyrics-view-background-only {
  display:block !important; position:absolute; inset:0; z-index:0; width:100%; height:100%; pointer-events:none;
}
.lyrics-view.lyrics-view-background-blur :is(.lyrics-background-surface,.lyrics-overlay) { filter:blur(24px); }

.lyrics-theme-background { position:absolute; inset:0; pointer-events:none; }

.lyrics-background-surface {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  background: var(--lyrics-window-base, var(--smw-lyrics-bg, var(--smw-bg-canvas)));
}

.lyrics-background-surface.has-cover-background {
  background-image: var(--lyrics-cover-bg);
  background-position: center;
  background-size: cover;
}

.lyrics-background-surface::before,
.lyrics-background-surface::after {
  position: absolute;
  inset: 0;
  content: "";
  pointer-events: none;
}

.lyrics-background-surface::before {
  inset: -18px;
  background-image: var(--lyrics-cover-bg);
  background-position: center;
  background-size: cover;
  filter: blur(16px) saturate(0.82) brightness(1.02);
  opacity: 0;
  transform: scale(1.02);
}

.lyrics-background-surface.has-cover-background::before {
  opacity: 1;
}

.lyrics-background-surface::after {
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

.lyrics-background-surface.has-cover-background::after {
  opacity: 0.82;
}

.lyrics-background-surface.renderer-owns-surface {
  background: var(--lyrics-window-base, var(--lyrics-surface, var(--smw-lyrics-bg)));
}

.lyrics-background-surface.native-wallpaper-scene {
  background: transparent;
}

/* The loading color and the live view use the same base. Don't slide in
   a stale poster, a cover blur, or an unconfigured background. */
.lyrics-background-surface:is(.lyrics-background-loading, .web-wallpaper-ready) {
  background: var(--lyrics-window-base, var(--smw-lyrics-bg, var(--smw-bg-canvas)));
}
.lyrics-background-surface:is(.lyrics-background-loading, .web-wallpaper-ready)::before,
.lyrics-background-surface:is(.lyrics-background-loading, .web-wallpaper-ready)::after { display: none; }

.lyrics-effects {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.lyrics-overlay {
  position: relative;
  z-index: 1;
  height: 100%;
  min-height: 0;
}
.lyrics-background-surface.renderer-owns-surface::before,
.lyrics-background-surface.renderer-owns-surface::after {
  display: none;
}

.lyrics-view > *:not(.lyrics-background-surface):not(.lyrics-theme-background):not(.lyrics-effects):not(.lyrics-collapse-slot):not(.lyrics-overlay) {
  position: relative;
  z-index: 1;
}

.lyrics-collapse-slot {
  position: absolute;
  inset: 16px 0 auto;
  z-index: 30;
  width: 100%;
  pointer-events: none;
}


</style>

