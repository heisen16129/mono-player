<script setup lang="ts">
import { ref } from 'vue';
import { SlotOutlet } from '../../ui-slots/renderer';
import { lyricsFontSlots as slots } from '../registerStyleTab';
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
import LyricsSettingSlider from './LyricsSettingSlider.vue';
import { defaultAppearance, fontChoices, fontFamily, type LyricsAppearance } from '../../lyrics-renderers/appearance';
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
   <LyricsSettingSlider label="字号" :value="settings.fontScale" :min=".85" :max="1.4" :step=".05"
    :display-value="Math.round(settings.fontScale * 100) + '%'" :default-value="defaultAppearance.fontScale" @change="save({ fontScale: $event })" />
   <div class="appearance-switches">
    <button type="button" role="switch" :aria-checked="settings.fontWeight === null"
     @click="save({ fontWeight: settings.fontWeight === null ? 400 : null })">自动字重</button>
   </div>
   <LyricsSettingSlider v-if="settings.fontWeight !== null" label="字重" :value="settings.fontWeight" :min="100" :max="900" :step="10"
    :display-value="settings.fontWeight" :default-value="400" @change="save({ fontWeight: $event })" />
   <LyricsSettingSlider label="整体透明度" :value="settings.opacity" :min=".2" :max="1" :step=".05"
    :display-value="Math.round(settings.opacity * 100) + '%'" :default-value="defaultAppearance.opacity" @change="save({ opacity: $event })" />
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
@import './lyricsAppearanceControls.css';
.font-group { display: grid; gap: 8px; border: 0; overflow: visible; }
.font-section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0; }
.font-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.font-tiles button { display: grid; gap: 5px; min-width: 0; padding: 0; border: 0; background: none; color: var(--smw-text-secondary); font: var(--smw-font-body); cursor: pointer; }
.font-tiles button span { display: grid; place-items: center; height: 46px; border: 1px solid var(--smw-border); border-radius: 8px; background: var(--smw-bg-input); color: var(--smw-text-primary); font-size: 18px; }
.font-tiles button[aria-pressed=true] span { border-color: var(--smw-button-primary); background: var(--smw-bg-selected); }
.font-tiles button[aria-pressed=true] small { color: var(--smw-text-primary); font-weight: var(--smw-font-weight-semibold); }
</style>
