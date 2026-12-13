<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { LyricsStyleSnapshot } from '../../../../packages/plugin-contracts/src/lyrics-style';
import LyricsStage from './LyricsStage.vue';
import type LyricsPanel from './LyricsPanel.vue';

const props = defineProps<{ readPreview: (cover: boolean, isolated: boolean) => LyricsStyleSnapshot; config: Record<string, unknown> }>();
const showCover = computed(() => props.config.showCover !== false);
const snapshot = computed(() => props.readPreview(showCover.value, false));
const panel = ref<InstanceType<typeof LyricsPanel> | null>(null);
function setPanel(instance: unknown) {
  panel.value = instance as typeof panel.value;
}
watch([panel, () => snapshot.value.activeLyricIndex, () => snapshot.value.lines, () => props.config.animation, showCover], () => {
  const scroller = panel.value?.panel;
  const row = scroller?.querySelector<HTMLElement>('p.current');
  if (scroller && row) {
    scroller.scrollTo({
      top: scroller.scrollTop + row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        - (scroller.clientHeight - row.offsetHeight) / 2,
      behavior: props.config.animation === false || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
}, { flush: 'post' });
function wordProgress(_line: unknown, lineIndex: number, wordIndex: number) {
  const word = snapshot.value.lines[lineIndex]?.words?.[wordIndex];
  if (!word || lineIndex !== snapshot.value.activeLyricIndex) return '0%';
  const time = snapshot.value.currentTime + snapshot.value.lyricTimeOffset;
  const end = snapshot.value.lines[lineIndex].words?.[wordIndex + 1]?.time ?? word.time + .3;
  return `${Math.min(1, Math.max(0, (time - word.time) / Math.max(.01, word.duration ?? end - word.time))) * 100}%`;
}
</script>

<template>
  <LyricsStage
    class="classic-preview-stage"
    :active-lyric-index="snapshot.activeLyricIndex"
    :cover-url="snapshot.cover ?? ''"
    :show-cover="showCover"
    :fade-inactive-lyrics="props.config.fadeInactiveLyrics !== false"
    :lyric-fade-strength="props.config.lyricFadeStrength"
    empty-message="暂无歌词"
    :is-empty="!snapshot.lines.length"
    is-player-dock-hidden
    :is-lyrics-pending="false"
    :is-scrolling="false"
    label="歌词预览"
    :lines="snapshot.lines"
    loading-text=""
    :lyric-word-progress="wordProgress"
    :scroll-thumb-top="0"
    :set-lyrics-panel-ref="setPanel"
  />
</template>

<style scoped>
.classic-preview-stage { box-sizing: border-box; padding-inline: clamp(28px, 5vw, 72px); }
.classic-preview-stage :deep(.lyrics-stage-panel) { opacity: var(--lyrics-text-opacity, 1); }
</style>
