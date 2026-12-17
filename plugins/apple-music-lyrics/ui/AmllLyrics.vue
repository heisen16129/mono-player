<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { DomLyricPlayer, LayoutAlignAnchor, LyricLineMouseEvent, type LyricLine } from '@applemusic-like-lyrics/core';
import '@applemusic-like-lyrics/core/style.css';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

const props = defineProps<{
  lines: LyricsStyleSnapshot['lines'];
  time: number;
  playing: boolean;
  track: string;
  alignPosition: number;
  enableBlur: boolean;
  enableScale: boolean;
  smoothScroll: boolean;
  showWordProgress: boolean;
  glowStrength: number;
}>();
const emit = defineEmits<{ seek: [seconds: number] }>();
const container = ref<HTMLElement>();
const glowStrength = computed(() => Number.isFinite(props.glowStrength)
  ? Math.max(0, Math.min(100, props.glowStrength)) : 100);
const glowStyle = computed(() => ({
  '--glow-inner-strength': `${glowStrength.value * .78}%`,
  '--glow-outer-strength': `${glowStrength.value * .58}%`,
}));
const milliseconds = (seconds: number) => Math.max(0, Math.round(seconds * 1000));
const timeline = computed(() => JSON.stringify(props.lines.filter(line => line.time !== null)));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function convertLines(): LyricLine[] {
  const lines = JSON.parse(timeline.value) as Array<LyricsStyleSnapshot['lines'][number] & { time: number }>;
  return lines.map((line, index) => {
    const startTime = milliseconds(line.time);
    const nextTime = lines[index + 1]?.time;
    const words = props.showWordProgress && line.words?.length ? line.words.map((word, wordIndex) => {
      const start = milliseconds(word.time);
      const next = line.words?.[wordIndex + 1]?.time ?? nextTime ?? word.time + .3;
      const end = word.duration && word.duration > 0 ? word.time + word.duration : next;
      return { word: word.text, startTime: start, endTime: Math.max(start + 1, milliseconds(end)) };
    }) : [];
    const endTime = Math.max(startTime + 1, milliseconds(nextTime ?? line.time + 5), words.at(-1)?.endTime ?? 0);
    return {
      startTime, endTime,
      words: words.length ? words : [{ word: line.text, startTime, endTime }],
      translatedLyric: '', romanLyric: '', isBG: false, isDuet: false,
    };
  });
}

let player: DomLyricPlayer | undefined;
let frame = 0;
let previousFrame = 0;
let previousTime = 0;

function applyOptions() {
  player?.setAlignPosition(props.alignPosition / 100);
  player?.setEnableBlur(props.enableBlur);
  player?.setEnableScale(props.enableScale);
  player?.setEnableSpring(props.smoothScroll && !reducedMotion.matches);
}

function loadLines() {
  previousTime = milliseconds(props.time);
  player?.setLyricLines(convertLines(), previousTime);
  player?.setCurrentTime(previousTime, true);
  if (props.playing) player?.resume();
  else player?.pause();
}

function render(timestamp: number) {
  if (!player) return;
  const delta = timestamp - (previousFrame || timestamp);
  const time = milliseconds(props.time);
  const seek = time < previousTime - 120 || time > previousTime + delta + 250;
  player.setCurrentTime(time, seek);
  player.update(Math.min(delta, 50));
  previousFrame = timestamp;
  previousTime = time;
  frame = requestAnimationFrame(render);
}

watch([timeline, () => props.track, () => props.showWordProgress], loadLines);
watch(() => props.playing, playing => {
  if (playing) player?.resume();
  else player?.pause();
});
watch(() => [props.alignPosition, props.enableBlur, props.enableScale, props.smoothScroll], applyOptions);

onMounted(() => {
  player = new DomLyricPlayer();
  player.setAlignAnchor(LayoutAlignAnchor.Center);
  player.setOptimizeOptions({ resetLineTimestamps: false });
  player.addEventListener('line-click', event => {
    if (event instanceof LyricLineMouseEvent) emit('seek', event.line.getLine().startTime / 1000);
  });
  container.value?.append(player.getElement());
  applyOptions();
  loadLines();
  reducedMotion.addEventListener('change', applyOptions);
  frame = requestAnimationFrame(render);
});

onUnmounted(() => {
  cancelAnimationFrame(frame);
  reducedMotion.removeEventListener('change', applyOptions);
  player?.dispose();
  player = undefined;
});
</script>

<template>
  <div ref="container" class="amll-stage" :class="{ 'scale-playing': enableScale && playing, 'glow-enabled': glowStrength > 0 }" :style="glowStyle" aria-label="歌词"></div>
</template>

<style scoped>
.amll-stage {
  height: 100%;
  font-family: var(--font-family, inherit);
  font-weight: var(--font-weight, 650);
  opacity: var(--text-opacity, 1);
  --amll-lp-font-size: var(--size);
  --amll-lp-color: var(--line-color, white);
  --amll-lp-hover-bg-color: transparent;
}

.amll-stage :deep(.amll-lyric-player.dom) {
  line-height: var(--line-height);
  mix-blend-mode: normal;
}

/* AMLL Core 0.5.0's generated selectors for line spacing and active lyrics. */
.amll-stage :deep(.FmKaba_lyricLine) {
  padding: calc(var(--line-gap) / 2) 4px;
}

.amll-stage :deep(.FmKaba_lyricLine:has(> .FmKaba_lyricMainLine)) {
  cursor: pointer;
}

/* Keep the active lyric's glyph glow from clipping to the line box. */
.amll-stage :deep(.FmKaba_lyricLine.FmKaba_active) {
  contain: layout style;
}

.amll-stage :deep(.FmKaba_lyricMainLine.FmKaba_active) {
  color: var(--highlight, white);
}

.glow-enabled :deep(.FmKaba_lyricMainLine.FmKaba_active) {
  text-shadow:
    0 0 .13em color-mix(in srgb, var(--glow, transparent) var(--glow-inner-strength), transparent),
    0 0 .36em color-mix(in srgb, var(--glow, transparent) var(--glow-outer-strength), transparent);
}

.amll-stage :deep(.FmKaba_lyricMainLine) {
  --mono-word-dark: color-mix(in srgb, var(--line-color, white) var(--mono-lyric-strength, 40%), transparent);
  color: var(--mono-word-dark);
  transform-origin: left center;
  transition: scale 250ms ease;
}

/* Word colors already express progress; moving masks must not clip glyphs. */
.amll-stage :deep(.FmKaba_lyricMainLine span) {
  mask-image: none !important;
  -webkit-mask-image: none !important;
  /* Core word animations set their own white shadow; keep the configured glyph glow instead. */
  text-shadow: inherit !important;
}

.amll-stage :deep(.FmKaba_lyricMainLine.FmKaba_active.mono-line-whole) {
  --mono-word-dark: var(--highlight, white);
}

.scale-playing :deep(.FmKaba_lyricMainLine:not(.FmKaba_active)) {
  scale: .97;
}

@media (prefers-reduced-motion: reduce) {
  .amll-stage :deep(.FmKaba_lyricMainLine) { transition: none; }
}
</style>
