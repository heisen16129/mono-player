<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

defineProps<{ source: string }>();
const allowed = ref(false);
const playing = ref(false);
const failed = ref(false);
let motion: MediaQueryList | undefined;

function update() {
  const next = !motion?.matches && !document.hidden;
  if (!next) playing.value = false;
  allowed.value = next;
}

onMounted(() => {
  motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  update();
});

onUnmounted(() => {
  motion?.removeEventListener('change', update);
  document.removeEventListener('visibilitychange', update);
});
</script>

<template>
  <video
    v-if="allowed && !failed"
    class="package-theme-video"
    :class="{ 'is-playing': playing }"
    :src="source"
    autoplay
    muted
    loop
    playsinline
    disablepictureinpicture
    disableremoteplayback
    aria-hidden="true"
    tabindex="-1"
    @playing="playing = true"
    @error="failed = true"
  />
</template>

<style scoped>
.package-theme-video {
  position: absolute;
  z-index: 0;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: right center;
  pointer-events: none;
  opacity: 0;
}

.package-theme-video.is-playing {
  opacity: 1;
}
</style>
