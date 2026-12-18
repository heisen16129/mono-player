<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { Maximize2, Minimize2, Minus, X } from '@lucide/vue';
import { onMounted, onUnmounted, ref } from 'vue';
import { t } from '../../ui-language/i18n';
import { useWindowControls } from '../composables/useWindowControls';
import { useWindowDrag } from '../../../composables/useWindowDrag';
import { windowPlatform } from '../../../platform/window';
import { SlotOutlet } from '../../ui-slots/renderer';

const props = defineProps<{ startupFailed?: boolean; extensions?: boolean }>();

const { startWindowDrag } = useWindowDrag();
const { isMaximized, minimizeWindow, toggleMaximizeWindow, closeWindow } = useWindowControls(() => Boolean(props.startupFailed));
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
    <SlotOutlet v-if="extensions" name="window.controls.actions" />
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
    <button class="window-control close" type="button" :aria-label="t(readSetting('locale'), 'close')" :title="t(readSetting('locale'), 'close')" @click.stop="closeWindow">
      <X :size="18" />
    </button>
  </div>
</template>

<style scoped>
.window-titlebar {
  position: relative;
  display: inline-grid;
  grid-auto-flow: column;
  grid-auto-columns: 32px;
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
.floating-window-controls:focus-within {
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
.floating-window-controls:focus-within::before {
  opacity: 1;
}

/* Keep the titlebar blur out of the way of button hover feedback. */
.floating-window-controls:has(.window-control:hover)::before {
  opacity: 0;
  transition: none;
}

:global(.mono-window.lyrics-open .floating-window-controls) {
  --smw-text-secondary: rgba(255, 255, 255, 0.68);
  --smw-text-primary: rgba(255, 255, 255, 0.96);
}

.floating-window-controls.is-dragging {
  cursor: grabbing;
}

.floating-window-controls :deep(.window-control) {
  height: var(--floating-titlebar-height);
  pointer-events: none;
}

.floating-window-controls:hover :deep(.window-control),
.floating-window-controls:focus-within :deep(.window-control) {
  pointer-events: auto;
}

/* Keep the return action reachable while the embedded wallpaper owns focus. */
.floating-window-controls:has(.window-wallpaper-control[aria-pressed="true"]) {
  height: var(--floating-titlebar-height);
}
.floating-window-controls :deep(.window-wallpaper-control[aria-pressed="true"]) {
  opacity: 1;
  pointer-events: auto;
}

.window-titlebar.floating-window-controls.startup-window-controls {
  z-index: 10001;
}

:deep(.window-control) {
  display: grid;
  width: 32px;
  height: 40px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 8px;
  color: var(--smw-text-secondary);
  background: transparent;
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease, background-color 120ms ease, color 120ms ease;
}

.window-titlebar :deep(.window-control):focus-visible {
  outline: 1px solid currentColor;
  outline-offset: -3px;
  box-shadow: none;
}

.window-titlebar:hover :deep(.window-control),
.window-titlebar.is-dragging :deep(.window-control),
.window-titlebar:focus-within :deep(.window-control) {
  opacity: 1;
}

:deep(.window-control):is(:hover, :focus-visible, [aria-pressed="true"]) {
  color: var(--smw-text-primary);
  background: linear-gradient(rgb(0 0 0 / 16%), rgb(0 0 0 / 16%)),
    color-mix(in srgb, currentColor 12%, transparent);
}

:deep(.window-control):active {
  background: linear-gradient(rgb(0 0 0 / 24%), rgb(0 0 0 / 24%)),
    color-mix(in srgb, currentColor 16%, transparent);
}

.window-control-maximize-icon {
  stroke-width: 1.9;
}

:deep(.window-control).close:hover {
  color: #d83b3b;
}
</style>
