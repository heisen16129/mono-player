<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from 'vue';

const id = 'lyrics-glass-' + useId();
const surface = ref<HTMLElement>();
const map = ref('');
const channels = [
  { name: 'red', scale: 180, x: -97.86, y: -.63, matrix: '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0' },
  { name: 'green', scale: 170, x: -90, y: 0, matrix: '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0' },
  { name: 'blue', scale: 160, x: -82.14, y: .63, matrix: '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0' },
];
const filter = computed(() => map.value ? `url("#${id}") saturate(1)` : undefined);
let observer: ResizeObserver | undefined;

onMounted(() => {
  const el = surface.value;
  if (!el || !/Chrom(?:e|ium)\//.test(navigator.userAgent) || !CSS.supports('backdrop-filter', 'url(#' + id + ')')) return;
  observer = new ResizeObserver(([entry]) => {
    const width = Math.max(240, Math.round(entry.contentRect.width));
    const height = Math.max(48, Math.round(entry.contentRect.height));
    const radius = Math.min(height / 2, Number.parseFloat(getComputedStyle(el).borderRadius));
    const edge = Math.min(width, height) * .035;
    // MineRadio's control-bar displacement map, sized to this surface.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="r" x1="100%" x2="0%"><stop stop-color="#0000"/><stop offset="1" stop-color="red"/></linearGradient>
        <linearGradient id="b" x2="0%" y2="100%"><stop stop-color="#0000"/><stop offset="1" stop-color="blue"/></linearGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="black"/>
      <rect width="${width}" height="${height}" rx="${radius}" fill="url(#r)"/>
      <rect width="${width}" height="${height}" rx="${radius}" fill="url(#b)" style="mix-blend-mode:difference"/>
      <rect x="${edge}" y="${edge}" width="${width - 2 * edge}" height="${height - 2 * edge}"
        rx="${radius}" fill="hsl(0 0% 50%)" style="filter:blur(11px)"/>
    </svg>`;
    map.value = 'data:image/svg+xml,' + encodeURIComponent(svg);
  });
  observer.observe(el);
});
onUnmounted(() => observer?.disconnect());
</script>

<template>
  <div ref="surface" class="playback-glass" :style="{ backdropFilter: filter }" aria-hidden="true">
    <svg v-if="map" width="0" height="0" class="glass-definitions">
      <defs>
        <filter :id="id" color-interpolation-filters="sRGB" x="-12%" y="-28%" width="124%" height="156%">
          <feImage :href="map" width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <template v-for="channel in channels" :key="channel.name">
            <feDisplacementMap in="SourceGraphic" in2="map" :scale="channel.scale"
              xChannelSelector="R" yChannelSelector="B" result="displaced" />
            <feOffset in="displaced" :dx="channel.x" :dy="channel.y" result="shifted" />
            <feMerge result="aligned"><feMergeNode in="SourceGraphic" /><feMergeNode in="shifted" /></feMerge>
            <feColorMatrix in="aligned" type="matrix" :values="channel.matrix" :result="channel.name" />
          </template>
          <feBlend in="red" in2="green" mode="screen" result="rg" />
          <feBlend in="rg" in2="blue" mode="screen" result="rgb" />
          <feGaussianBlur in="rgb" stdDeviation=".5" />
        </filter>
      </defs>
    </svg>
  </div>
</template>

<style scoped>
.playback-glass {
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  pointer-events: none;
  background: rgba(0, 0, 0, .10);
  backdrop-filter: blur(12px) saturate(1.8) brightness(1.16);
  box-shadow: inset 0 0 2px 1px rgba(255, 255, 255, .35), inset 0 0 10px 4px rgba(255, 255, 255, .15);
}
.glass-definitions { position: absolute; }
</style>
