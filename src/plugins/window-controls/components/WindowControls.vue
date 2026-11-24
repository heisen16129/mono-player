<script setup lang="ts">
import { Maximize2, Minimize2, Minus, X } from '@lucide/vue';
import { onMounted, onUnmounted, ref } from 'vue';
import { t } from '../../../i18n';
import { usePlayerStore } from '../../../stores/player';
import { useWindowControls } from '../composables/useWindowControls';
import { useWindowDrag } from '../../../composables/useWindowDrag';
import { windowPlatform } from '../../../platform/window';

const emit = defineEmits<{
  requestClose: [];
}>();

const player = usePlayerStore();
const { startWindowDrag } = useWindowDrag();
const { isMaximized, minimizeWindow, toggleMaximizeWindow, closeWindow } = useWindowControls(() => emit('requestClose'));
const dragging = ref(false);

async function dragTitlebar(event: MouseEvent) {
  const started = startWindowDrag(event, true);
  dragging.value = event.defaultPrevented;
  if (!await started) dragging.value = false;
}

function checkDragReleased(event: MouseEvent) {
  // Windows can consume mouseup while moving the native window.
  if ((event.buttons & 1) === 0) dragging.value = false;
}

onMounted(() => {
  window.addEventListener('mousemove', checkDragReleased, true);
  window.addEventListener('mouseup', checkDragReleased, true);
});
onUnmounted(() => {
  window.removeEventListener('mousemove', checkDragReleased, true);
  window.removeEventListener('mouseup', checkDragReleased, true);
});
</script>

<template>
  <div v-if="windowPlatform.capabilities.nativeControls" class="window-titlebar" :class="{ 'is-dragging': dragging }" @mousedown.self="dragTitlebar">
    <button class="window-control" type="button" aria-label="最小化" title="最小化" @click.stop="minimizeWindow">
      <Minus :size="18" />
    </button>
    <button
      class="window-control"
      type="button"
      :aria-label="isMaximized ? '还原' : '最大化'"
      :title="isMaximized ? '还原' : '最大化'"
      @click.stop="toggleMaximizeWindow"
    >
      <Minimize2 v-if="isMaximized" class="window-control-maximize-icon" :size="14" />
      <Maximize2 v-else class="window-control-maximize-icon" :size="14" />
    </button>
    <button class="window-control close" type="button" :aria-label="t(player.settings.locale, 'close')" :title="t(player.settings.locale, 'close')" @click.stop="closeWindow">
      <X :size="18" />
    </button>
  </div>
</template>

<style scoped>
.window-titlebar {
  position: relative;
  display: inline-grid;
  grid-template-columns: repeat(3, 32px);
  align-items: center;
  height: 40px;
}

.window-titlebar.floating-window-controls {
  --floating-titlebar-height: 28px;
  position: fixed;
  inset: 0 0 auto;
  z-index: 200;
  display: grid;
  justify-content: end;
  height: 18px;
  padding-right: 8px;
  pointer-events: auto;
  overflow: hidden;
  user-select: none;
}

.floating-window-controls:hover,
.floating-window-controls.is-dragging,
.floating-window-controls:has(.window-control:focus-visible) {
  height: var(--floating-titlebar-height);
  cursor: grab;
}

.floating-window-controls::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  background: color-mix(in srgb, var(--smw-bg-panel) 8%, transparent);
  backdrop-filter: blur(3px);
  mask-image: linear-gradient(to bottom, #000, transparent);
  transition: opacity 120ms ease;
}

.floating-window-controls:hover::before,
.floating-window-controls.is-dragging::before,
.floating-window-controls:has(.window-control:focus-visible)::before {
  opacity: 1;
}

:global(.mono-window.lyrics-open .floating-window-controls) {
  --smw-text-secondary: rgba(255, 255, 255, 0.68);
  --smw-text-primary: rgba(255, 255, 255, 0.96);
}

.floating-window-controls.is-dragging {
  cursor: grabbing;
}

.floating-window-controls .window-control {
  height: var(--floating-titlebar-height);
  pointer-events: none;
}

.floating-window-controls:hover .window-control,
.floating-window-controls:has(.window-control:focus-visible) .window-control {
  pointer-events: auto;
}

.window-control {
  display: grid;
  width: 32px;
  height: 40px;
  place-items: center;
  padding: 0;
  border: 0;
  color: var(--smw-text-secondary);
  background: transparent;
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease;
}

.window-titlebar .window-control:focus-visible {
  outline: 1px solid currentColor;
  outline-offset: -3px;
  box-shadow: none;
}

.window-titlebar:hover .window-control,
.window-titlebar.is-dragging .window-control,
.window-titlebar:has(.window-control:focus-visible) .window-control {
  opacity: 1;
}

.window-control:hover {
  color: var(--smw-text-primary);
  background: transparent;
}

.window-control-maximize-icon {
  stroke-width: 1.9;
}

.window-control.close:hover {
  color: #d83b3b;
  background: transparent;
}
</style>
