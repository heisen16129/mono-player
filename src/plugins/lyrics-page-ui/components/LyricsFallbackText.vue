<script setup lang="ts">
import { computed } from 'vue';
import type { LyricsRendererContext } from '../../lyrics-renderers/types/lyricsRenderer';
const props = defineProps<{ context: LyricsRendererContext }>();
const text = computed(() => {
  const context = props.context;
  if (context.lines.length) return context.lines[Math.max(0, context.activeLyricIndex)]?.text ?? context.lines[0].text;
  return context.isLoading ? context.loadingText : context.emptyMessage;
});
</script>
<template>
  <div class="lyrics-fallback" :style="{ color: context.lyricColor ?? undefined, fontSize: context.fontSize + 'px' }">{{ text }}</div>
</template>
<style scoped>
.lyrics-fallback { display:grid; place-items:center; min-height:100%; box-sizing:border-box; padding:2rem; text-align:center; font-weight:600; }
</style>
