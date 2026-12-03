<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { computed } from 'vue';
import { SlotOutlet } from '../../ui-slots/renderer';
import { lyricsFontSlots as slots } from '../registerStyleTab';
import { usePlayerStore } from '../../../stores/player';
import { useLyricsColors } from '../../lyrics-renderers/composables/useLyricsColors';
import SettingsColorSwatch from '../../../components/settings/SettingsColorSwatch.vue';

const player = usePlayerStore();
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
const { settings, update } = useLyricsAppearance();
const { base, highlight, glow, useCover } = useLyricsColors(true);
const presets = ['#ffffff', '#e0dce4', '#57515e', '#a9b8c8', '#9db8cf', '#7ec8d8', '#65cfb1', '#7fa893', '#d8d5c5', '#c2af7e', '#daa65f', '#c18ba6', '#d46588', '#9d84ce', '#8b66ff', '#627bdb', '#3c9ed8', '#28bfc1', '#245c4c', '#6e2038', '#101418'];
const rows = computed(() => [
  { key: 'base', title: settingsText('lyrics.color'), color: base.value, linked: useCover.value, label: settingsText('cover') },
  { key: 'lyricHighlightColor', title: settingsText('highlight'), color: highlight.value, linked: !(settings.value.lyricHighlightColor ?? player.settings.lyricHighlightColor), label: settingsText('follow.lyrics') },
  { key: 'lyricGlowColor', title: settingsText('glow'), color: glow.value, linked: !(settings.value.lyricGlowColor ?? player.settings.lyricGlowColor), label: settingsText('follow.highlight') },
] as const);
function custom(key: string, color: string) {
  if (key === 'base') {
    void update({ lyricFontColor: color, useThemeLyricColor: false }).catch(console.warn);
  } else void update({ [key]: color }).catch(console.warn);
}
function link(key: string) {
  if (key === 'base') void update({ useThemeLyricColor: true }).catch(console.warn);
  else void update({ [key]: '' }).catch(console.warn);
}
</script>

<template>
  <details class="lyrics-settings-card">
    <summary>{{ settingsText('color.and.glow') }}</summary>
    <div class="color-body">
      <div v-for="row in rows" :key="row.key" class="color-row">
        <SettingsColorSwatch :label="row.title" :value="row.color" @change="custom(row.key, $event)" />
        <span><strong>{{ row.title }}</strong><small>{{ row.linked ? row.label : row.color.toUpperCase() }}</small></span>
        <button type="button" class="source-action" :class="{ active: row.linked }" :aria-pressed="row.linked" @click="link(row.key)">{{ row.key === 'base' ? (settingsText('artwork')) : (settingsText('follow')) }}</button>
      </div>
      <SlotOutlet :name="slots.colorRows" />
      <div class="palette-section">
        <h4>歌词预设色</h4>
        <div class="palette" role="group" aria-label="歌词预设色">
          <button type="button" class="swatch auto" :aria-pressed="useCover" @click="link('base')">AUTO</button>
          <button v-for="color in presets" :key="color" type="button" class="swatch" :style="{ background: color }" :aria-label="color" :title="color" :aria-pressed="!useCover && base === color" @click="custom('base', color)" />
          <SlotOutlet :name="slots.presets" />
        </div>
        <SlotOutlet :name="slots.afterPresets" />
      </div>
    </div>
    <SlotOutlet :name="slots.afterColors" />
  </details>
</template>

<style scoped>
h4 { margin: 0; font-size: 12px; font-weight: 600; }
.color-body { border: 1px solid var(--smw-border); border-radius: 13px; background: var(--smw-bg-panel); }
.color-row + .color-row, .palette-section { border-top: 1px solid var(--smw-border); }
.palette-section { display: grid; gap: 9px; padding: 12px 15px; }
.palette { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.swatch { aspect-ratio: 8 / 5; border: 1px solid var(--smw-border); border-radius: 7px; cursor: pointer; }
.auto { color: var(--smw-text-primary); background: var(--smw-bg-input); font: inherit; font-size: 11px; font-weight: 650; }
.swatch[aria-pressed=true] { outline: 1px solid var(--smw-button-primary); outline-offset: 1px; }
.auto[aria-pressed=true] { background: var(--smw-bg-selected); }
.color-row { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; align-items: center; gap: 9px; min-height: 54px; padding: 7px 15px; }
.color-row > span:not(.color-swatch) { display: grid; gap: 2px; }
strong { font-size: 12px; } small { font-size: 11px; color: var(--smw-text-secondary); }
.source-action { display: inline-grid; place-items: center; min-height: 28px; padding: 0 10px; border: 1px solid var(--smw-border); border-radius: 7px; color: var(--smw-text-body); background: var(--smw-bg-input); font: inherit; font-size: 11px; font-weight: 650; cursor: pointer; }
.source-action:hover { border-color: var(--smw-border-strong); background: var(--smw-bg-hover); }
button:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
</style>
