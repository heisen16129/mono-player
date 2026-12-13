<script setup lang="ts">
import type { LyricLine } from '../../../types/music';

defineProps<{
  lyric: string;
  words: LyricLine['words'];
  wordProgress: string[];
}>();
</script>

<template>
  <div class="desktop-lyrics-text">
    <strong :class="{ 'is-word-synced': words?.length }" :aria-label="lyric">
      <template v-if="words?.length">
        <span v-for="(word, i) in words" :key="i" class="desktop-lyric-word" aria-hidden="true"
          :style="{ '--desktop-word-progress': wordProgress[i] ?? '0%' }" v-text="word.text" />
      </template>
      <template v-else>{{ lyric }}</template>
    </strong>
  </div>
</template>

<style scoped>
.desktop-lyrics-text {
  display: grid;
  width: min(100%, 900px);
  padding: 0 20px;
  border: 0;
  background: transparent;
  box-shadow: none;
  text-align: center;
}

.desktop-lyrics-text strong {
  overflow: hidden;
  font-size: clamp(18px, 4vh, 24px);
  font-weight: 800;
  line-height: 1.2;
  text-overflow: ellipsis;
  text-shadow:
    0 2px 8px rgba(0, 0, 0, 0.26),
    0 8px 24px color-mix(in srgb, var(--desktop-lyric-glow-color, currentColor) 35%, transparent);
  white-space: nowrap;
}
.desktop-lyrics-text strong.is-word-synced {
  text-shadow: none;
  filter: drop-shadow(0 2px 4px rgb(0 0 0 / .55))
    drop-shadow(0 3px 8px color-mix(in srgb, var(--desktop-lyric-glow-color) 28%, transparent));
}
.desktop-lyric-word {
  white-space: pre;
  color: transparent;
  background: linear-gradient(90deg,
    var(--desktop-lyric-color) 0 var(--desktop-word-progress),
    color-mix(in srgb, var(--desktop-lyric-base-color, white) 64%, transparent) var(--desktop-word-progress) 100%);
  background-clip: text;
  -webkit-background-clip: text;
}
</style>
