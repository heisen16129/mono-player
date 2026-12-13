<script setup lang="ts">
import { useRendererInteractions } from './useInteractions';
import { computed, ref, watch } from 'vue';
import type { LyricsRendererContext } from './types/lyricsRenderer';
import LyricsStage from './components/LyricsStage.vue';
import LyricsHeaderBar from './components/LyricsHeaderBar.vue';
import LyricsRendererSurface from './components/LyricsRendererSurface.vue';

const props = defineProps<{
  context: LyricsRendererContext;
}>();

const stageRef = ref<{ lyricsAnchorOffset?: () => number | null } | null>(null);

const interaction=useRendererInteractions(()=>props.context,stageRef);
const showCover = computed(() => props.context.config.showCover !== false);
watch(showCover, () => {
  if (props.context.isOpen) void interaction.syncLyricsToCurrentTime();
}, { flush: 'post' });
</script>

<template>
  <LyricsRendererSurface
    :context="props.context"
    :class="{'mono-static-lyrics':props.context.config.animation===false,'mono-custom-weight':props.context.appearance?.fontWeight!=null}"
    :window-background-opacity="props.context.background.windowOpacity"
  >
    <template #header>
      <div class="lyrics-renderer-header">
        <LyricsHeaderBar :album="props.context.album" :artist="props.context.artist" :title="props.context.title" />
      </div>
    </template>
    <LyricsStage
      ref="stageRef"
      :active-lyric-index="interaction.activeLyricIndex.value"
      :cover-url="interaction.coverUrl.value"
      :show-cover="showCover"
      :fade-inactive-lyrics="props.context.config.fadeInactiveLyrics !== false"
      :lyric-fade-strength="props.context.config.lyricFadeStrength"
      :empty-message="props.context.emptyMessage"
      :is-empty="!props.context.lines.length"
      :is-player-dock-hidden="props.context.isPlayerDockHidden"
      :is-lyrics-pending="props.context.isLoading && !props.context.lines.length"
      :is-scrolling="interaction.isLyricsListScrolling.value"
      :label="props.context.label"
      :lines="props.context.lines"
      :loading-text="props.context.loadingText"
      :lyric-word-progress="interaction.lyricWordProgress"
      :scroll-thumb-top="interaction.scrollThumbTop.value"
      :set-lyrics-panel-ref="interaction.setLyricsPanelRef"
      @begin-browse="interaction.beginLyricBrowse"
      @cover-error="interaction.handleCoverError"
      @hide-scrollbar="interaction.hideLyricsScrollbar"
      @open-search="interaction.openSearch"
      @restore-realtime="interaction.restoreRealtimeLyrics"
      @scroll="interaction.syncScrollThumb"
      @seek="interaction.seekToLyric"
      @wheel="interaction.handleLyricsWheel"
    />
  </LyricsRendererSurface>
</template>

<style scoped>
.lyrics-renderer-header{position:absolute;inset:16px 0 auto;z-index:20;display:grid;width:100%;justify-items:center}
:deep(.lyrics-panel p){font-family:var(--lyrics-font-family,inherit)}.mono-custom-weight :deep(.lyrics-panel p){font-weight:var(--lyrics-font-weight)}.mono-static-lyrics :deep(.lyrics-panel *){transition:none!important;animation:none!important}
</style>
