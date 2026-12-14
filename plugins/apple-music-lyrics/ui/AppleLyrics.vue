<script setup lang="ts">
import { computed } from 'vue';
import AmllLyrics from './AmllLyrics.vue';
import { useLyricsStage } from './useLyricsStage';
const { snapshot, config, time, status, seek } = useLyricsStage();
const track = computed(() => JSON.stringify([snapshot.value?.title, snapshot.value?.artist, snapshot.value?.album]));
const style = computed(() => ({
  '--size': `${(snapshot.value?.typography?.fontSize ?? 28) * (snapshot.value?.typography?.fontScale ?? 1)}px`,
  '--font-family': snapshot.value?.typography?.fontFamily,
  '--font-weight': snapshot.value?.typography?.fontWeight ?? undefined,
  '--text-opacity': snapshot.value?.typography?.opacity,
  '--line-color': snapshot.value?.typography?.color,
  '--highlight': snapshot.value?.typography?.highlight,
  '--glow': snapshot.value?.typography?.glow,
  '--line-height': config.value.lineHeight,
  '--line-gap': `${config.value.lineGap}em`,
  '--lyric-focus': `${config.value.alignPosition}%`,
  '--mono-lyric-strength': `${Math.max(0, Math.min(100, config.value.lyricFade))}%`,
}));
const lines = computed(() => snapshot.value?.lines ?? []);
const hasTimedLyrics = computed(() => lines.value.some(line => line.time !== null));

function seekLine(seconds: number) {
  seek.value?.(Math.max(0, seconds - (snapshot.value?.lyricTimeOffset ?? 0)));
}
</script>

<template>
  <main class="stage" :class="{ 'with-cover': config.showCover }" :style="style">
    <div v-if="config.showCover" class="album">
      <div class="cover" :class="{ playing: snapshot?.isPlaying }">
        <img v-if="snapshot?.cover" :src="snapshot.cover" alt="">
        <span v-else aria-hidden="true">♫</span>
      </div>
      <strong>{{ snapshot?.title }}</strong>
      <small>{{ snapshot?.artist }}</small>
    </div>
    <div class="panel">
      <AmllLyrics v-if="hasTimedLyrics" :lines="lines" :time="time" :track="track"
        :playing="snapshot?.isPlaying ?? false" :align-position="config.alignPosition"
        :enable-blur="config.enableBlur" :enable-scale="config.enableScale"
        :smooth-scroll="config.smoothScroll" :show-word-progress="config.showWordProgress" :glow-strength="config.glowStrength"
        @seek="seekLine" />
      <div v-else-if="lines.length" class="static-lyrics" aria-label="歌词">
        <div v-for="(line, index) in lines" :key="index">{{ line.text }}</div>
      </div>
      <p v-else class="lyrics-status" role="status">{{ status }}</p>
    </div>
  </main>
</template>

<style>
* { box-sizing: border-box; }
html, body, #app { margin: 0; width: 100%; height: 100%; overflow: hidden; }
body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
</style>

<style scoped>
.stage { display: grid; grid-template-columns: minmax(0, 1fr); height: 100%; max-width: 1320px; margin: auto; color: white; }
.stage.with-cover { grid-template-columns: minmax(140px, 340px) minmax(0, 1fr); gap: clamp(24px, 8vw, 120px); }
.album { align-self: center; justify-self: center; width: 100%; max-width: min(340px, 55vh); min-width: 0; }
.cover { aspect-ratio: 1; display: grid; place-items: center; overflow: hidden; border-radius: 12px; background: #232329; font-size: 48px; }
.cover { transform: scale(.85); transition: transform 450ms cubic-bezier(.2, .8, .2, 1); }
.cover.playing { transform: scale(1); }
.cover img { width: 100%; height: 100%; object-fit: cover; }
.album strong, .album small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.album strong { margin-top: 20px; font-size: 18px; }
.album small { margin-top: 4px; opacity: .75; }
.panel { position: relative; min-height: 0; container-type: size; }
.static-lyrics, .lyrics-status { padding-inline: 4px; color: var(--line-color, white); font-family: var(--font-family, inherit); font-size: var(--size); font-weight: var(--font-weight, 650); line-height: var(--line-height); opacity: var(--text-opacity, 1); }
.lyrics-status { position: absolute; inset: var(--lyric-focus) 0 auto; margin: 0; transform: translateY(-50%); }
.static-lyrics { color: color-mix(in srgb, var(--line-color, white) var(--mono-lyric-strength, 40%), transparent); height: 100%; overflow: auto; }
.static-lyrics > div { margin-bottom: var(--line-gap); }
@media(max-width: 540px) { .stage.with-cover { grid-template-columns: minmax(0, 1fr); } .album { display: none; } }
@media(prefers-reduced-motion: reduce) { .cover { transition: none; } }
</style>
