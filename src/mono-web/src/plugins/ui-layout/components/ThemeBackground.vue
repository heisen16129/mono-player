<script setup lang="ts">
import { computed, inject } from 'vue';
import { themeBackgroundPresentation } from '../windowBackground';
import PackageThemeVideo from './PackageThemeVideo.vue';

const props = defineProps<{ live?: boolean }>();
const theme = inject(themeBackgroundPresentation, null);
const video = computed(() => props.live ? theme?.value.video ?? '' : '');
const style = computed(() => ({
  '--smw-theme-bg-image': theme?.value.image ? 'url(' + JSON.stringify(theme.value.image) + ')' : 'none',
}));
</script>

<template>
  <div class="theme-background" :style="style" :class="{
    'has-theme-background': theme?.photo,
    'package-theme-background': theme?.artwork,
    'startup-light-backdrop': theme?.startupLight,
  }" aria-hidden="true">
    <PackageThemeVideo v-if="video" :key="video" :source="video" />
  </div>
</template>

<style scoped>
.theme-background {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  background: var(--smw-bg-canvas);
}

.theme-background::before {
  position: absolute;
  inset: 0;
  pointer-events: none;
  content: "";
  background-image: var(--smw-theme-bg-image);
  background-position: var(--smw-theme-bg-position);
  background-repeat: var(--smw-theme-bg-repeat);
  background-size: var(--smw-theme-bg-size);
  opacity: var(--smw-theme-bg-opacity);
}

.theme-background::after {
  position: absolute;
  inset: 0;
  pointer-events: none;
  content: "";
}

.theme-background.has-theme-background::before {
  filter: saturate(0.9) contrast(0.96) brightness(0.88);
}

.theme-background.has-theme-background::after {
  background: rgba(246, 252, 239, 0.28);
}

/* One static startup plate, painted once beneath the main-window regions. */
.theme-background.startup-light-backdrop {
  background:
    radial-gradient(122% 104% at 50% 42%, transparent 52%, rgb(0 0 0 / 5.5%) 100%),
    radial-gradient(60% 40% at 50% 45%, rgb(255 255 255 / 28%) 0%, transparent 100%),
    radial-gradient(120% 90% at 78% 12%, rgb(255 255 255 / 85%) 0%, transparent 55%),
    linear-gradient(168deg, var(--smw-bg-canvas) 0%, #e5e3df 42%, #e5e3df 100%);
}

/* Package artwork should remain visible without the light photo-theme tint. */
.theme-background.package-theme-background::before {
  opacity: 1;
  background-position: right center;
}

.theme-background.package-theme-background::after {
  background: linear-gradient(90deg, rgb(5 9 20 / 82%), rgb(5 9 20 / 62%) 56%, rgb(5 9 20 / 42%)),
              linear-gradient(0deg, rgb(4 9 19 / 72%), transparent 28%);
}

</style>
