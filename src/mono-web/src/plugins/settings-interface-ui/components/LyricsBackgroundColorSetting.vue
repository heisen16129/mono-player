<script setup lang="ts">
import { computed, ref } from 'vue';
import SettingsColorSwatch from '../../../components/settings/SettingsColorSwatch.vue';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import type { Locale } from '../../ui-language/types/locale';
import type { LyricsBackgroundSettings } from '../../lyrics-renderers/types/background';
import { settingsText } from '../../ui-language/settingsText';
import LyricsCoverColorPicker from './LyricsCoverColorPicker.vue';

const props = defineProps<{ coverUrl: string; locale: Locale; value: LyricsBackgroundSettings }>();
const emit = defineEmits<{
  preview: [patch: Partial<LyricsBackgroundSettings>];
  update: [patch: Partial<LyricsBackgroundSettings>];
}>();
const pickerOpen = ref(false);
const dominantColor = useArtworkDominantColor(() => props.coverUrl,
  () => props.value.colorMode === 'cover' && !props.value.coverColor);
const displayedColor = computed(() => props.value.colorMode === 'cover'
  ? props.value.coverColor || dominantColor.value || props.value.color
  : props.value.color);

function applyCoverColor(color: string) {
  emit('update', { source: 'color', colorMode: 'cover', coverColor: color });
  pickerOpen.value = false;
}
</script>

<template>
  <div class="background-color-row">
    <SettingsColorSwatch :label="settingsText('background.color')" :value="value.color" :display-color="displayedColor"
      @input="emit('preview', { color: $event, colorMode: 'custom' })"
      @change="emit('update', { color: $event, colorMode: 'custom' })" />
    <span class="color-copy">
      <strong>{{ settingsText('background.color') }}</strong>
      <small>{{ displayedColor.toUpperCase() }}</small>
    </span>
    <span class="color-actions">
      <button type="button" :aria-pressed="value.source === 'color' && value.colorMode === 'custom'"
        @click="emit('update', { source: 'color', colorMode: 'custom' })">{{ settingsText('custom') }}</button>
      <button type="button" :aria-pressed="value.source === 'color' && value.colorMode === 'cover'"
        :disabled="!coverUrl" @click="pickerOpen = true">{{ settingsText('artwork.color') }}</button>
    </span>
    <LyricsCoverColorPicker v-if="pickerOpen" :cover-url="coverUrl" :locale="locale" :selected-color="displayedColor"
      @close="pickerOpen = false" @confirm="applyCoverColor" />
  </div>
</template>

<style scoped>
.background-color-row { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; align-items: center; gap: 9px; min-height: 56px; padding: 7px 8px; }
.color-copy { display: grid; min-width: 0; gap: 2px; font: var(--smw-font-body); }
.color-copy strong { font: var(--smw-font-nav); }
.color-copy small { font: var(--smw-font-caption);  color: var(--smw-text-secondary); }
.color-actions { display: flex; flex-wrap: wrap; gap: 5px; }
.color-actions button { min-height: 28px; padding: 0 var(--background-action-padding, 10px); border: 1px solid var(--smw-border); border-radius: 7px; color: var(--smw-text-primary); background: var(--smw-bg-input); font: var(--smw-font-control);  cursor: pointer; }
.color-actions button[aria-pressed=true] { border-color: var(--smw-border-strong); background: var(--smw-bg-selected); }
.color-actions button:disabled { opacity: .45; cursor: default; }
</style>
