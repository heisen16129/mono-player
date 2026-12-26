<script setup lang="ts">
import WallpaperEngineWebBackground from './WallpaperEngineWebBackground.vue';
import type { WallpaperWebSession } from '../../lyrics-page-ui/composables/useWallpaperEngineWeb';
import { computed } from 'vue';
import { selectLyricsBackground } from '../../lyrics-renderers/backgrounds/selectLyricsBackground';
import StyledLyricsBackground from '../../lyrics-renderers/backgrounds/StyledLyricsBackground.vue';
import WebWallpaperPresentation from '../../lyrics-renderers/backgrounds/WebWallpaperPresentation.vue';
import LyricsBackgroundLayer from '../../lyrics-renderers/components/LyricsBackgroundLayer.vue';
import type { LyricsAppearance } from '../../lyrics-renderers/appearance';
import type { LyricsRendererBackgroundContext } from '../../lyrics-renderers/types/lyricsRenderer';

const props = defineProps<{
  background: LyricsRendererBackgroundContext;
  settings: LyricsAppearance;
  coverUrl: string | null;
  paused: boolean;
  suspended?: boolean;
  useStyledBackground: boolean;
  plugin: boolean;
  loading?: boolean;
  webSession?: WallpaperWebSession | null;
  onWebReady?: () => void;
  onWebFailed?: () => void;
  webReady?: boolean;
  interactive?: boolean;
  preview?: boolean;
}>();
const kind = computed(() => selectLyricsBackground({
  plugin: props.plugin,
  loading: props.loading,
  useStyledBackground: props.useStyledBackground,
  liveWeb: !!props.webSession,
  webPoster: !!(props.preview && props.background.source === 'wallpaper'
    && props.background.wallpaperProjectType === 'web' && props.background.mediaUrl
    && (props.background.monetTuning || props.background.nomandTuning)),
}));
</script>

<template>
  <div v-if="kind !== 'plugin' && kind !== 'loading'" class="lyrics-background-host">
    <div v-if="kind === 'web-live' || kind === 'web-poster'" class="web-wallpaper"
      :class="{ ready: kind === 'web-poster' || webReady }">
      <WebWallpaperPresentation :background="background" :cover-url="coverUrl"
        :interactive="kind === 'web-live' && !!interactive" :paused="paused">
        <img v-if="kind === 'web-poster' && background.mediaUrl" class="web-wallpaper-poster" :src="background.mediaUrl" alt="">
        <WallpaperEngineWebBackground v-else-if="webSession" :key="webSession.sessionId" :session="webSession"
          :interactive="!!interactive" @ready="onWebReady?.()" @failed="onWebFailed?.()" />
      </WebWallpaperPresentation>
      <div v-if="kind === 'web-live' && webReady && !interactive && !background.monetTuning && !background.nomandTuning"
        class="web-shade" aria-hidden="true" />
    </div>
    <StyledLyricsBackground v-else-if="kind === 'styled'" :in-player="!preview" :settings="settings" :cover-url="coverUrl" :paused="paused" />
    <LyricsBackgroundLayer v-else :background="background" :cover-url="coverUrl" :window-opacity="background.windowOpacity" :suspended="suspended" />
  </div>
</template>

<style scoped>
.lyrics-background-host, .web-wallpaper, .web-shade { position: absolute; inset: 0; }
.lyrics-background-host { z-index: 0; pointer-events: none; }
.web-wallpaper-poster { display: block; width: 100%; height: 100%; object-fit: cover; }
.web-wallpaper { opacity: 0; }
.web-wallpaper.ready { opacity: 1; transition: opacity 180ms ease-out; }
.web-shade { background: rgba(0, 0, 0, 0.24); pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .web-wallpaper.ready { transition: none; }
}
</style>
