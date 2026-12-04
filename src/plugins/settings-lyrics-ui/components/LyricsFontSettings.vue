<script setup lang="ts">
import { ref } from 'vue';
import { SlotOutlet } from '../../ui-slots/renderer';
import { lyricsFontSlots as slots } from '../registerStyleTab';
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
import { fontChoices, fontFamily, type LyricsAppearance } from '../../lyrics-renderers/appearance';
import LyricsColorEffectsSetting from './LyricsColorEffectsSetting.vue';
import LyricsFontPicker from './LyricsFontPicker.vue';

const { settings } = useLyricsAppearance();
const props = defineProps<{ save: (patch: Partial<LyricsAppearance>) => void }>();
const fonts = fontChoices.filter(font => ['sans', 'serif', 'mono', 'custom'].includes(font.id));
const pickerOpen = ref(false);
function chooseFont(family: string) {
 props.save({ font: 'custom', customFont: family });
 pickerOpen.value = false;
}
</script>

<template>
 <div class="shared-settings">
  <details class="lyrics-settings-card" open>
   <summary>字体与排版</summary>
   <div class="setting-group font-group">
   <div class="setting-row font-section">
    <span>字体</span>
    <div class="font-tiles">
     <button v-for="font in fonts" :key="font.id" type="button"
      :aria-pressed="settings.font === font.id || (settings.font === 'system' && font.id === 'sans')"
      @click="font.id === 'custom' ? pickerOpen = true : save({ font: font.id })">
      <span :style="{ fontFamily: fontFamily(font.id, settings.customFont) }">永Aa</span>
      <small>{{ font.id === 'custom' ? '自定义字体' : font.name }}</small>
     </button>
    </div>
   </div>
   <label class="setting-row slider-row">
    <span>字号 <small>{{ Math.round(settings.fontScale * 100) }}%</small></span>
    <input type="range" min=".85" max="1.4" step=".05" :value="settings.fontScale"
     :style="{ '--progress': (settings.fontScale - .85) / .55 * 100 + '%' }"
     @input="save({ fontScale: Number(($event.target as HTMLInputElement).value) })">
    <span class="size-ticks" aria-hidden="true"><small v-for="size in [90, 100, 110, 125]" :key="size" :style="{ left: (size - 85) / 55 * 100 + '%' }">{{ size }}%</small></span>
   </label>
   <label class="setting-row">
    <span>自动字重</span><input type="checkbox" role="switch" :checked="settings.fontWeight === null" @change="save({ fontWeight: ($event.target as HTMLInputElement).checked ? null : 400 })">
   </label>
   <label v-if="settings.fontWeight !== null" class="setting-row slider-row">
    <span>字重 <small>{{ settings.fontWeight }}</small></span>
    <input type="range" min="100" max="900" step="10" :value="settings.fontWeight"
     :style="{ '--progress': (settings.fontWeight - 100) / 8 + '%' }"
     @input="save({ fontWeight: Number(($event.target as HTMLInputElement).value) })">
   </label>
   <label class="setting-row slider-row">
    <span>整体透明度 <small>{{ Math.round(settings.opacity * 100) }}%</small></span>
    <input type="range" min=".2" max="1" step=".05" :value="settings.opacity"
     :style="{ '--progress': (settings.opacity - .2) / .8 * 100 + '%' }"
     @input="save({ opacity: Number(($event.target as HTMLInputElement).value) })">
   </label>
   <SlotOutlet :name="slots.rows" />
  </div>
  </details>
  <SlotOutlet :name="slots.afterFont" />
  <LyricsColorEffectsSetting />
  <SlotOutlet :name="slots.sections" />
  <LyricsFontPicker v-if="pickerOpen" :selected="settings.font === 'custom' ? settings.customFont : ''" @close="pickerOpen = false" @select="chooseFont" />
 </div>
</template>

<style scoped>
@import './lyricsSharedSettings.css';
@import './lyricsSlider.css';
.font-group .setting-row { min-height: 54px; padding: 12px 15px; }
.font-section { display: grid; gap: 8px; }
.font-section { grid-template-columns: minmax(0, 1fr); }
.font-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.font-tiles button { display: grid; gap: 5px; min-width: 0; padding: 0; border: 0; background: none; color: var(--smw-text-secondary); font: var(--smw-font-body); cursor: pointer; }
.font-tiles button span { display: grid; place-items: center; height: 46px; border: 1px solid var(--smw-border); border-radius: 8px; background: var(--smw-bg-input); color: var(--smw-text-primary); font-size: 18px; }
.font-tiles button[aria-pressed=true] span { border-color: var(--smw-button-primary); background: var(--smw-bg-selected); }
.font-tiles button[aria-pressed=true] small { color: var(--smw-text-primary); font-weight: var(--smw-font-weight-semibold); }
.slider-row > .size-ticks { position: relative; height: 15px; margin: -4px 7.5px 0; }
.size-ticks small { position: absolute; transform: translateX(-50%); }
</style>
