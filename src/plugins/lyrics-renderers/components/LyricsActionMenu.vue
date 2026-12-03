<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import LyricsFontSizeControl from './LyricsFontSizeControl.vue';
import { SlotOutlet } from '../../ui-slots/renderer';
import LyricsMenuItem from './LyricsMenuItem.vue';

defineProps<{
  fontSize: number;
  left: number;
  top: number;
}>();

const emit = defineEmits<{
  decreaseFontSize: [];
  increaseFontSize: [];
  openSettings: [];
}>();
</script>

<template>
  <div
    class="lyrics-font-menu"
    :style="{ left: `${left}px`, top: `${top}px` }"
    role="menu"
    :aria-label="uiText('歌词操作')"
    @contextmenu.prevent
    @click.stop
    @pointerdown.stop
  >
    <LyricsFontSizeControl :font-size="fontSize" @decrease="emit('decreaseFontSize')" @increase="emit('increaseFontSize')" />
    <span class="lyrics-menu-separator" aria-hidden="true"></span>
    <LyricsMenuItem disabled>{{ uiText('操作') }}</LyricsMenuItem>
    <LyricsMenuItem @select="emit('openSettings')">{{ uiText('设置') }}</LyricsMenuItem>
    <SlotOutlet name="lyrics.menu.actions" />
  </div>
</template>

<style scoped>
.lyrics-font-menu {
  position: fixed;
  z-index: 40;
  display: grid;
  gap: 0;
  width: 204px;
  padding: 8px 0;
  border: 1px solid var(--smw-border);
  border-radius: 6px;
  color: var(--smw-text-body);
  background: var(--smw-bg-input);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.12);
}

.lyrics-menu-separator {
  display: block;
  height: 1px;
  margin: 6px 0;
  background: var(--smw-border-soft);
}
</style>
