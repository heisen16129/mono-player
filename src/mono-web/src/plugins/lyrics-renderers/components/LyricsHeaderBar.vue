<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  album: string;
  artist: string;
  title: string;
}>();

const subtitleRef = ref<HTMLElement | null>(null);
const subtitleTextRef = ref<HTMLElement | null>(null);
const isSubtitleOverflowing = ref(false);
const subtitleStyle = ref<Record<string, string>>({});

function measureSubtitle() {
  const container = subtitleRef.value;
  const text = subtitleTextRef.value;
  if (!container || !text) return;
  const distance = text.scrollWidth - container.clientWidth;
  isSubtitleOverflowing.value = distance > 1;
  subtitleStyle.value = {
    '--subtitle-scroll-distance': `${Math.max(0, distance)}px`,
    '--subtitle-scroll-duration': `${Math.max(1, distance / 35)}s`,
  };
}

watch(() => [props.artist, props.album], () => void nextTick(measureSubtitle));
onMounted(() => {
  measureSubtitle();
  window.addEventListener('resize', measureSubtitle);
});
onBeforeUnmount(() => window.removeEventListener('resize', measureSubtitle));
</script>

<template>
  <header class="lyrics-heading">
    <h1>{{ title }}</h1>
    <p ref="subtitleRef" :class="{ 'is-overflowing': isSubtitleOverflowing }">
      <span ref="subtitleTextRef" class="lyrics-heading-subtitle" :style="subtitleStyle">
        {{ artist }} - {{ album }}
      </span>
    </p>
  </header>
</template>

<style scoped>
.lyrics-heading {
  display: grid;
  width: 100%;
  min-width: 0;
  justify-items: center;
  gap: 8px;
  padding-top: 16px;
  text-align: center;
}

.lyrics-heading h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 620;
  line-height: 1.1;
}

.lyrics-heading p {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  overflow: hidden;
  margin: 0;
  color: var(--smw-text-secondary);
  font-size: 14px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.lyrics-heading-subtitle {
  display: inline-block;
  white-space: nowrap;
}

.lyrics-heading p.is-overflowing:hover .lyrics-heading-subtitle {
  animation: lyrics-subtitle-marquee var(--subtitle-scroll-duration) linear infinite alternate;
}

@keyframes lyrics-subtitle-marquee {
  to {
    transform: translateX(calc(0px - var(--subtitle-scroll-distance)));
  }
}

@media (prefers-reduced-motion: reduce) {
  .lyrics-heading p.is-overflowing:hover .lyrics-heading-subtitle {
    animation: none;
  }
}
</style>
