<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { uiText } from '../ui-language/uiText';
import { useLyricsPageActions } from './useActions';

const props = defineProps<{ scene?: string; track?: unknown }>();
const { service, isLyricSyncOpen, lyricTimeOffset, shiftLyricTiming } = useLyricsPageActions();
const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const available = computed(() => props.scene === 'lyrics' && Boolean(props.track && service.value));
const open = computed(() => available.value && isLyricSyncOpen.value);
const formattedOffset = computed(() => (lyricTimeOffset.value > 0 ? '+' : '') + lyricTimeOffset.value.toFixed(1) + ' s');
watch(open, (shown, _, cleanup) => {
  if (!shown || typeof document === 'undefined') return;
  const outside = (event: PointerEvent) => {
    if (root.value && !event.composedPath().includes(root.value)) isLyricSyncOpen.value = false;
  };
  document.addEventListener('pointerdown', outside, true);
  cleanup(() => document.removeEventListener('pointerdown', outside, true));
});
function onEscape(event: KeyboardEvent) {
  if (!open.value) return;
  event.stopPropagation();
  isLyricSyncOpen.value = false;
  trigger.value?.focus();
}
</script>

<template>
  <div v-if="scene === 'lyrics'" ref="root" class="lyrics-sync-action" :data-lyrics-sync-open="open || undefined" @keydown.esc="onEscape">
    <button ref="trigger" type="button" class="icon-button lyrics-sync-trigger" :title="uiText('同步歌词')"
      :aria-label="uiText('同步歌词')" :aria-expanded="open" :disabled="!available"
      @click="isLyricSyncOpen = !isLyricSyncOpen">
      <span aria-hidden="true">词</span>
    </button>
    <div v-if="open" class="lyrics-sync-popover" role="group" :aria-label="uiText('同步歌词')">
      <div class="lyrics-sync-heading">
        <span>{{ uiText('同步歌词') }}</span>
        <output aria-live="polite">{{ formattedOffset }}</output>
      </div>
      <div class="lyrics-sync-buttons">
        <button type="button" :title="uiText('歌词延后 0.1 秒')" :aria-label="uiText('歌词延后 0.1 秒')" @click="shiftLyricTiming(-0.1)">−0.1</button>
        <button type="button" :title="uiText('重置歌词偏移')" :aria-label="uiText('重置歌词偏移')" @click="lyricTimeOffset = 0">0</button>
        <button type="button" :title="uiText('歌词提前 0.1 秒')" :aria-label="uiText('歌词提前 0.1 秒')" @click="shiftLyricTiming(0.1)">+0.1</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lyrics-sync-action { position: relative; display: flex; }
.lyrics-sync-trigger { display: grid; place-items: center; font-size: 16px; font-weight: 650; border: 0; background: transparent; cursor: pointer; }
.lyrics-sync-trigger:where(:hover, [aria-expanded="true"]) { background: var(--smw-bg-hover); }
.lyrics-sync-trigger:disabled { opacity: .45; cursor: default; }
.lyrics-sync-popover {
  position: absolute; z-index: 2; bottom: calc(100% + 16px); left: 50%; transform: translateX(-50%);
  display: grid; gap: 10px; width: 196px; padding: 10px; box-sizing: border-box;
  border: 1px solid rgb(255 255 255 / .18); border-radius: 12px;
  background: rgb(25 28 34 / .86); color: #fff; backdrop-filter: blur(18px);
  box-shadow: 0 6px 24px rgb(0 0 0 / .2);
}
.lyrics-sync-popover::before { content: ''; position: absolute; inset: 100% 0 -16px; }
.lyrics-sync-heading { display: flex; align-items: center; justify-content: space-between; font: var(--smw-font-caption); }
.lyrics-sync-heading output { font-variant-numeric: tabular-nums; }
.lyrics-sync-buttons { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.lyrics-sync-buttons button {
  min-height: 28px; padding: 0 5px; border: 1px solid rgb(255 255 255 / .13); border-radius: 6px;
  color: inherit; background: rgb(255 255 255 / .07); font: inherit; cursor: pointer;
}
.lyrics-sync-buttons button:hover { background: rgb(255 255 255 / .16); }
</style>
