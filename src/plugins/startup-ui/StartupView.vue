<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue';

const props = defineProps<{ shellReady: boolean; finish: () => void; reveal?: () => void }>();
const minVisibleMs = 900;
let mountedAt: number | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let finished = false;

function scheduleFinish() {
  clearTimeout(timer);
  if (mountedAt === undefined || !props.shellReady || finished) return;
  timer = setTimeout(() => {
    if (finished || !props.shellReady) return;
    finished = true;
    props.finish();
  }, Math.max(0, minVisibleMs - (performance.now() - mountedAt)));
}

onMounted(() => {
  mountedAt = performance.now();
  scheduleFinish();
});
watch(() => props.shellReady, scheduleFinish);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <main class="mono-startup-default" role="status" aria-label="Mono">
    <span aria-hidden="true">M</span>
  </main>
</template>

<style scoped>
.mono-startup-default {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.mono-startup-default > span {
  display: grid;
  width: 48px;
  height: 48px;
  place-items: center;
  border-radius: 50%;
  color: white;
  background: var(--smw-button-primary, #4a90e2);
  font-family: system-ui, sans-serif;
  font-size: 24px;
  font-weight: 800;
}
</style>
