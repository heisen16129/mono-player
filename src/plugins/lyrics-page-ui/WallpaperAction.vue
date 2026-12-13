<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { settingsText } from '../ui-language/settingsText';
import { useLyricsPageActions } from './useActions';

const { wallpaperAvailable, wallpaperInteractive, toggleWallpaperInteraction } = useLyricsPageActions();
const label = computed(() => settingsText(wallpaperInteractive.value ? 'wallpaper.web.back.to.lyrics' : 'wallpaper.web.interact'));
const hovered = ref(false);
const keyboardFocused = ref(false);
const tooltip = ref({ top: '0px', right: '0px' });

function positionTooltip(event: PointerEvent | FocusEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  tooltip.value = { top: (rect.bottom + 5) + 'px', right: (window.innerWidth - rect.left - rect.width / 2) + 'px' };
}
function showHover(event: PointerEvent) {
  if (event.pointerType === 'touch') return;
  positionTooltip(event);
  hovered.value = true;
}
function showKeyboardFocus(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).matches(':focus-visible')) return;
  positionTooltip(event);
  keyboardFocused.value = true;
}
watch(wallpaperAvailable, available => {
  if (!available) { hovered.value = false; keyboardFocused.value = false; }
});
</script>

<template>
  <button v-if="wallpaperAvailable" class="window-control window-wallpaper-control" type="button"
    :aria-label="label" :aria-pressed="wallpaperInteractive"
    @pointerenter="showHover" @pointerleave="hovered = false"
    @focus="showKeyboardFocus" @blur="keyboardFocused = false"
    @click.stop="toggleWallpaperInteraction">
    <ArrowLeft v-if="wallpaperInteractive" :size="15" />
    <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M11 19H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7" />
      <path d="m3 15 5-4 3 3" />
      <circle cx="15.5" cy="7.5" r="1.5" />
      <path d="m13 12 8.5 4.5-4 .9-1.1 4.1z" />
    </svg>
  </button>
  <Teleport to="body">
    <span v-if="wallpaperAvailable && (hovered || keyboardFocused)"
      class="wallpaper-action-tooltip" :style="tooltip" aria-hidden="true">{{ label }}</span>
  </Teleport>
</template>

<style scoped>
.wallpaper-action-tooltip {
  position: fixed;
  z-index: 201;
  transform: translateX(50%);
  padding: 4px 8px;
  border: 1px solid var(--smw-border, #7776);
  border-radius: 5px;
  background: var(--smw-bg-panel, #292929);
  color: var(--smw-text-primary, #fff);
  box-shadow: 0 2px 6px #0003;
  font: var(--smw-font-caption, 12px system-ui);
  white-space: nowrap;
  pointer-events: none;
}
</style>
