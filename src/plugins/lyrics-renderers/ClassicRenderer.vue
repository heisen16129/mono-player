<script setup lang="ts">
import { ref } from 'vue';
import type { LyricsRendererContext } from '../../types/lyricsRenderer';
import type { PlayerDockController } from '../../types/playerDockController';
import LyricsStage from './components/LyricsStage.vue';
import LyricsHeaderBar from './components/LyricsHeaderBar.vue';
import LyricsRendererSurface from './components/LyricsRendererSurface.vue';

const props = defineProps<{
  context: LyricsRendererContext;
  playerDockController?: PlayerDockController | null;
}>();

const stageRef = ref<{ lyricsAnchorOffset?: () => number | null } | null>(null);

function lyricsAnchorOffset() {
  return stageRef.value?.lyricsAnchorOffset?.() ?? null;
}

defineExpose({ lyricsAnchorOffset });
</script>

<template>
  <LyricsRendererSurface
    :context="props.context"
    :class="{'mono-static-lyrics':props.context.config.animation===false,'mono-custom-weight':props.context.appearance?.fontWeight!=null}"
    :player-dock-controller="props.playerDockController"
    :window-background-opacity="props.context.background.windowOpacity"
  >
    <template #header>
      <div class="lyrics-renderer-header">
        <LyricsHeaderBar :album="props.context.album" :artist="props.context.artist" :title="props.context.title" />
      </div>
    </template>
    <LyricsStage
      ref="stageRef"
      :active-lyric-index="props.context.activeLyricIndex"
      :cover-url="props.context.coverUrl ?? ''"
      :empty-message="props.context.emptyMessage"
      :is-empty="!props.context.lines.length"
      :is-player-dock-hidden="props.context.isPlayerDockHidden"
      :is-lyric-sync-open="props.context.isLyricSyncOpen"
      :is-lyrics-pending="props.context.isLoading && !props.context.lines.length"
      :is-scrolling="props.context.isScrolling"
      :label="props.context.label"
      :lines="props.context.lines"
      :loading-text="props.context.loadingText"
      :lyric-word-progress="props.context.lyricWordProgress"
      :scroll-thumb-top="props.context.scrollThumbTop"
      :set-lyrics-panel-ref="props.context.setLyricsPanelRef"
      @begin-browse="props.context.beginBrowse"
      @cover-error="props.context.coverError"
      @hide-scrollbar="props.context.hideScrollbar"
      @open-search="props.context.openSearch"
      @restore-realtime="props.context.restoreRealtime"
      @scroll="props.context.syncScroll"
      @seek="props.context.seek"
      @shift-timing="props.context.shiftTiming"
      @wheel="props.context.handleWheel"
    />
  </LyricsRendererSurface>
</template>

<style scoped>
.lyrics-renderer-header{position:absolute;inset:16px 0 auto;z-index:20;display:grid;width:100%;justify-items:center}
:deep(.lyrics-panel p){font-family:var(--lyrics-font-family,inherit)}.mono-custom-weight :deep(.lyrics-panel p){font-weight:var(--lyrics-font-weight)}.mono-static-lyrics :deep(.lyrics-panel *){transition:none!important;animation:none!important}
</style>
