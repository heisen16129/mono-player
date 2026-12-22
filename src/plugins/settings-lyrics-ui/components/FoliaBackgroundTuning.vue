<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { SlotOutlet } from '../../ui-slots/renderer';
import { lyricsBackgroundSectionSlots as slots } from '../registerStyleTab';
import { computed, ref } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { Info } from '@lucide/vue';
import LyricsSettingSlider from './LyricsSettingSlider.vue';
import SettingsColorSwatch from '../../../components/settings/SettingsColorSwatch.vue';
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
import { useLyricsBackgroundMediaSelection } from '../../lyrics-renderers/composables/useLyricsBackgroundMediaSelection';
import { useConfiguredBackground } from '../../../composables/useBackgroundResource';
import LyricsBackgroundCropDialog from '../../settings-interface-ui/components/LyricsBackgroundCropDialog.vue';
import LyricsBackgroundColorSetting from '../../settings-interface-ui/components/LyricsBackgroundColorSetting.vue';
import LyricsBackgroundCoverActions from './LyricsBackgroundCoverActions.vue';
import UrlBackgroundSettings from './UrlBackgroundSettings.vue';
import WallpaperEnginePicker from '../../settings-interface-ui/components/WallpaperEnginePicker.vue';
import { wallpaperProjectSettings } from '../../settings-interface-ui/services/wallpaperProjectSettings';
import { type WallpaperEngineProject } from '../../settings-interface-ui/types/wallpaperEngine';
import type { LyricsBackgroundSettings } from '../../lyrics-renderers/types/background';
import {fields,type TuningMode,type BackgroundSettings,type Field} from '../../lyrics-renderers/backgrounds/settings';
import { defaultAppearance, type LyricsAppearancePatch } from '../../lyrics-renderers/appearance';
const props=defineProps<{mode:TuningMode;coverUrl:string;save:(patch:LyricsAppearancePatch)=>Promise<boolean>}>();
const {settings, mediaFor, mediaProfile, updateMedia, whenSaved}=useLyricsAppearance();
const player = usePlayerStore();
const background = computed(() => mediaFor(props.mode));
const profile = () => mediaProfile(props.mode);
function saveMedia(patch: Partial<LyricsBackgroundSettings>) {
 void updateMedia(props.mode, patch).catch(() => { error.value = "背景设置保存失败，请重试。"; });
}
const embedded = computed(() => props.mode === 'sora' && settings.value.backgroundMode === 'url');
const config=computed(()=>settings.value.backgrounds[props.mode] as unknown as Record<string,string|number|boolean>);
const visible=computed(()=>fields[props.mode].map(field => field.key === 'backgroundSource' && props.mode === 'sora' ? { ...field, options: field.options?.filter(option => option.value !== 'default') } : field).filter(field=>{
 if(field.key==='blank' && config.value.backgroundSource==='default')return false;
 if(field.effect&&field.effect!==config.value.effect)return false;
 if(field.key==='overlayOpacity'&&!config.value.overlayEnabled)return false;
 if(field.key==='backgroundDriftStrength'&&!config.value.backgroundDriftEnabled)return false;
 if(field.key==='backgroundHalfPaneOffsetX'&&config.value.backgroundLayout!=='half-pane-gradient')return false;
 if(field.key==='backgroundWashCustomColor'&&config.value.backgroundWashColorMode!=='custom')return false;
 return true;
}));
const isLatent = computed(() => props.mode === 'latent');
const isMonet = computed(() => props.mode === 'monet');
const monetGroups = [
 { slot: slots.source, title: '背景来源', keys: ['backgroundSource'] },
 { slot: slots.layout, title: '布局与对齐', keys: ['backgroundLayout', 'backgroundHalfPaneOffsetX', 'backgroundDriftEnabled', 'backgroundDriftStrength'] },
 { slot: slots.visual, title: '视觉增强与滤镜', keys: ['backgroundBlurPx', 'backgroundSaturation', 'backgroundGrayscale'] },
 { slot: slots.wash, title: '叠色与水洗', keys: ['backgroundOverlayOpacity', 'backgroundWash', 'backgroundStreaksEnabled', 'backgroundWashColorMode', 'backgroundWashCustomColor'] },
];
const groups = computed(() => {
 if (props.mode === 'sora') {
  const sections: { slot: typeof slots.source | typeof slots.empty; title: string; fields: Field[] }[] = [
   { slot: slots.source, title: '背景来源', fields: visible.value.filter(field => field.key === 'backgroundSource') },
  ];
  if (!embedded.value && config.value.backgroundSource === 'empty') {
   sections.push({ slot: slots.empty, title: '空背景', fields: visible.value.filter(field => field.key === 'blank') });
  }
  return sections;
 }
 if (props.mode === 'nomand') {
  const sourceFields = ['imageSource', 'overlayEnabled', 'overlayOpacity'];
  return [
   { slot: slots.nomand, title: '漫游背景', fields: sourceFields.flatMap(key => visible.value.filter(field => field.key === key)) },
   { slot: slots.effects, title: '效果', fields: visible.value.filter(field => !sourceFields.includes(field.key)) },
  ];
 }
 if (isMonet.value) return monetGroups.map(({ slot, title, keys }) => ({
  slot,
  title,
  fields: keys.flatMap(key => visible.value.filter(field => field.key === key)),
 }));
 if (!isLatent.value) return [{ slot: undefined, title: '', fields: visible.value }];
 const pixel = visible.value.filter(field => field.key.startsWith('dithering'));
 const fluid = visible.value.filter(field => field.key.startsWith('mesh'));
 return [
  { slot: slots.latent, title: '隐现背景', fields: visible.value.filter(field => !pixel.includes(field) && !fluid.includes(field)) },
  { slot: slots.pixel, title: '像素背景', fields: pixel },
  { slot: slots.fluid, title: '流体背景', fields: fluid },
 ];
});
const latentLabels: Record<string, string> = {
 displayMode: '显示图层', dynamicOnlyInPlayer: '仅在播放页启用动态效果',
 overlayEnabled: '可读性叠色', overlayOpacity: '叠色透明度',
};
const latentOptions: Record<string, string> = {
 dithering: '像素', mesh: '流体', both: '混合', 'cover-only': '仅封面取色',
};
const defaults = computed(() => defaultAppearance.backgrounds[props.mode] as unknown as Record<string, unknown>);
function isSwitch(field: Field | undefined) {
 return field !== undefined && typeof config.value[field.key] === 'boolean';
}
function switchRun(items: Field[], index: number) {
 const end = items.findIndex((field, cursor) => cursor > index && !isSwitch(field));
 return items.slice(index, end === -1 ? items.length : end);
}
function formatValue(key: string, step?: number) {
 const value = Number(config.value[key]);
 if (['overlayOpacity', 'ditheringOpacity'].includes(key)) return `${Math.round(value * 100)}%`;
 if (isMonet.value) {
  if (key === 'backgroundBlurPx') return `${value} px`;
  if (key === 'backgroundHalfPaneOffsetX') return `${value}%`;
  return `${Math.round(value * 100)}%`;
 }
 return value.toFixed(step && step < 1 ? 2 : 0);
}
function change(key:string,value:string|number|boolean) {
 if (props.mode === 'sora' && key === 'backgroundSource') {
  if (value === 'url') return props.save({ backgroundMode: 'url' });
  // Restore the Sora renderer and apply the source together; saved URLs stay intact.
  return props.save({ backgroundMode: 'sora', backgrounds: { sora: { ...settings.value.backgrounds.sora, backgroundSource: value as typeof settings.value.backgrounds.sora.backgroundSource } } });
 }
 return props.save({backgrounds:{[props.mode]:{...config.value,[key]:value}} as Partial<BackgroundSettings>});
}
const sourceKey = computed(() => props.mode === 'nomand' ? 'imageSource' : 'backgroundSource');
const colorBackground = computed(() => ({ ...background.value, source: 'color' as const }));
function updateColor({ source: _, ...patch }: Partial<LyricsBackgroundSettings>) {
 saveMedia(patch);
}
const wallpaperPickerOpen = ref(false);
const wallpaperPreviewPath = computed(() => {
 const wallpaper = background.value;
 if (embedded.value || config.value[sourceKey.value] !== 'wallpaper' || !wallpaper.wallpaperProjectId) return '';
 return wallpaper.wallpaperPreviewPath || (wallpaper.wallpaperProjectType === 'image' ? wallpaper.wallpaperMediaPath : '');
});
const wallpaperPreview = useConfiguredBackground(
 () => wallpaperPreviewPath.value ? 'wallpaperPreview' : null,
 () => wallpaperPreviewPath.value, whenSaved, () => true, profile,
);
function selectWallpaper(project: WallpaperEngineProject, manualRoot: string) {
 saveMedia(wallpaperProjectSettings(project, manualRoot));
 wallpaperPickerOpen.value = false;
}
const imagePath = computed(() => background.value.mediaKind === 'image' ? background.value.mediaPath : '');
const imageName = computed(() => imagePath.value.split(/[\\/]/).pop() || '');
const error = ref('');
const cropOpen = ref(false);
const cropImage = useConfiguredBackground(() => !embedded.value && imagePath.value ? 'media' : null, () => imagePath.value, whenSaved, () => true, profile);
function applyCrop(crop: Pick<LyricsBackgroundSettings, 'positionX' | 'positionY' | 'scale'>) {
 saveMedia(crop);
 change(sourceKey.value, 'uploaded-global');
 cropOpen.value = false;
}
const { chooseMedia, clearMedia: clearImage, selecting } = useLyricsBackgroundMediaSelection(({ mediaPath, mediaKind }) => {
 const clearActiveMedia = !mediaPath && background.value.source === 'media';
 saveMedia({ mediaPath, mediaKind, ...(clearActiveMedia ? { source: 'cover' } : {}) });
 if (mediaPath) change(sourceKey.value, 'uploaded-global');
 else if (config.value[sourceKey.value] === 'uploaded-global') change(sourceKey.value, props.mode === 'sora' ? 'empty' : 'cover-derived');
}, true);
async function chooseImage() {
 try {
  await chooseMedia();
  await whenSaved();
  error.value = '';
 } catch {
  error.value = '背景图片选择失败，请重试。';
 }
}
</script>
<template>
 <div class="shared-settings">
  <component :is="group.title ? 'details' : 'section'" v-for="group in groups" :key="mode + group.title" :open="mode === 'sora' && group.slot === slots.source" class="tuning-section" :class="{'lyrics-settings-card': group.title}">
   <summary v-if="group.title">{{ group.title }}</summary>
   <div class="setting-group folia-group">
   <template v-for="(field, index) in group.fields" :key="field.key">
   <template v-if="isSwitch(field)">
    <div v-if="!isSwitch(group.fields[index - 1])" class="appearance-switches">
     <button v-for="item in switchRun(group.fields, index)" :key="item.key" type="button" role="switch"
      :aria-checked="Boolean(config[item.key])" @click="change(item.key, !config[item.key])">
      <span v-if="item.key === 'blank'" class="blank-label" title="开启后仅保留纯色背景，关闭星空粒子。">完全空白 <Info :size="13" aria-hidden="true" /></span>
      <span v-else>{{ latentLabels[item.key] || item.label }}</span>
     </button>
    </div>
   </template>
   <LyricsSettingSlider v-else-if="typeof config[field.key] === 'number' && field.min != null && field.max != null"
    :label="latentLabels[field.key] || field.label" :min="field.min" :max="field.max" :step="field.step"
    :value="Number(config[field.key])" :display-value="formatValue(field.key, field.step)"
    :default-value="Number(defaults[field.key])" @change="change(field.key, $event)" />
   <div v-else class="setting-row" :class="{'source-selector':field.key===sourceKey,'layout-row':['backgroundLayout','effect'].includes(field.key)}">
    <span>{{ latentLabels[field.key] || field.label }}</span>
    <div v-if="field.key==='backgroundLayout' && field.options" class="layout-choices" role="group" :aria-label="field.label">
     <button v-for="option in [...field.options].reverse()" :key="option.value" type="button" :aria-pressed="config[field.key] === option.value" @click="change(field.key, option.value)">
      <span class="layout-picture" :class="option.value" aria-hidden="true" />
      {{ option.value === 'half-pane-gradient' ? '半屏渐变' : option.label }}
     </button>
    </div>
    <div v-else-if="field.key==='effect' && field.options" class="layout-choices effect-choices" role="group" :aria-label="field.label">
     <button v-for="option in field.options" :key="option.value" type="button" :aria-pressed="config.effect === option.value" @click="change('effect', option.value)">
      <span class="layout-picture" :class="option.value" aria-hidden="true" />{{ option.label }}
     </button>
    </div>
    <div v-else-if="field.options" class="segments" role="group" :aria-label="latentLabels[field.key] || field.label">
     <button v-for="option in field.key === 'displayMode' ? [...field.options].reverse() : field.options" :key="option.value" type="button" :aria-pressed="!embedded && config[field.key] === option.value" @click="change(field.key, option.value)">{{ latentOptions[option.value] || option.label }}</button>
     <button v-if="mode === 'sora' && field.key === sourceKey" type="button" :aria-pressed="embedded" @click="change(sourceKey, 'url')">嵌入</button>
     <SlotOutlet v-if="!embedded && field.key === sourceKey" :name="slots.sourceTabs" :slot-props="{ mode, coverUrl, source: config[sourceKey] }" />
    </div>

    <SettingsColorSwatch v-else :label="field.label" :value="config[field.key] as string" @input="change(field.key,$event)" />
   </div>
   <template v-if="field.key===sourceKey && !embedded">
    <div v-if="config[sourceKey] === 'wallpaper'" class="setting-row image-source-row">
     <span class="image-source-thumbnail" aria-hidden="true">
      <img v-if="wallpaperPreviewPath && wallpaperPreview.url.value" :src="wallpaperPreview.url.value" alt="" @error="wallpaperPreview.fail" />
     </span>
     <span class="image-source-heading">
      <strong>Wallpaper Engine</strong>
      <small :title="background.wallpaperTitle">{{ background.wallpaperTitle || '未选择壁纸' }}</small>
     </span>
     <div class="image-actions"><button type="button" @click="wallpaperPickerOpen=true">壁纸库</button></div>
    </div>
    <div v-else-if="config[sourceKey] === 'cover-derived'" class="setting-row image-source-row">
     <span class="image-source-thumbnail" aria-hidden="true">
      <img v-if="coverUrl" :src="coverUrl" alt="" />
     </span>
     <span class="image-source-heading">
      <strong>封面</strong>
      <small :title="player.currentTrack?.album || player.currentTrack?.title">{{ coverUrl ? player.currentTrack?.album || player.currentTrack?.title || '当前封面' : '暂无封面' }}</small>
     </span>
     <LyricsBackgroundCoverActions :cover-url="coverUrl" />
    </div>
    <LyricsBackgroundColorSetting v-else-if="config[sourceKey] === 'color'"
     :value="colorBackground" :cover-url="coverUrl" :locale="readSetting('locale')"
     @update="updateColor" />
    <div v-else-if="config[sourceKey] === 'uploaded-global'" class="setting-row image-source-row">
     <span class="image-source-thumbnail" aria-hidden="true">
      <img v-if="imagePath && cropImage.url.value" :src="cropImage.url.value" alt="" @error="cropImage.fail" />
     </span>
     <span class="image-source-heading"><strong>上传背景图</strong><small :title="imageName">{{ imageName || '未选择图片' }}</small></span>
     <div class="image-actions">
      <button type="button" :disabled="selecting" @click="chooseImage">选择图片</button>
      <button type="button" :disabled="selecting || !imagePath" @click="clearImage">清空背景图</button>
      <button type="button" :disabled="selecting || !imagePath || !cropImage.url.value" @click="cropOpen=true">裁切</button>
     </div>
    </div>
   </template>
   </template>
   <SlotOutlet v-if="group.slot" :name="group.slot + '.rows'" :slot-props="{ mode, coverUrl }" />
   </div>
   <SlotOutlet v-if="group.slot" :name="group.slot" :slot-props="{ mode, coverUrl }" />
  </component>
  <UrlBackgroundSettings v-if="embedded" :save="save" />
  <p v-if="error" class="notice" role="alert">{{error}}</p>
  <LyricsBackgroundCropDialog
   v-if="cropOpen"
   :color="background.color"
   :is-video="false"
   :locale="readSetting('locale')"
   :media-url="cropImage.url.value"
   :position-x="background.positionX"
   :position-y="background.positionY"
   :scale="background.scale"
   @close="cropOpen=false"
   @confirm="applyCrop"
  />
  <WallpaperEnginePicker
   v-if="wallpaperPickerOpen"
   :locale="readSetting('locale')"
   :manual-root="background.wallpaperRoot"
   :selected-id="background.wallpaperProjectId"
   @close="wallpaperPickerOpen=false"
   @select="selectWallpaper"
  />
 </div>
</template>
<style scoped>
@import './lyricsSharedSettings.css';
@import './lyricsAppearanceControls.css';
.tuning-section { min-width: 0; }
section.tuning-section, details.tuning-section[open] { display: grid; gap: 8px; }
.folia-group { display: grid; gap: 8px; border: 0; overflow: visible; }
.folia-group > .setting-row { border: 1px solid var(--smw-border); border-radius: var(--button-radius, 8px); background: var(--smw-bg-input); }
.appearance-switches .blank-label { display: flex; align-items: center; gap: 7px; }
.blank-label svg { color: var(--smw-text-secondary); }
.layout-choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.layout-choices button { display: grid; gap: 7px; padding: 6px; }
.layout-choices button[aria-pressed=true] { border-color: var(--smw-button-primary); background: var(--smw-bg-selected); }
.layout-picture { aspect-ratio: 2; border-radius: 4px; background: var(--smw-bg-panel); border: 1px solid var(--smw-border); }
.layout-picture.full-overlay { background: var(--smw-bg-selected); }
.layout-picture.half-pane-gradient { background: linear-gradient(90deg, var(--smw-bg-selected) 30%, var(--smw-bg-panel) 66%); }
.effect-choices { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.effect-choices .layout-picture { background-color: var(--smw-bg-selected); }
.effect-choices .dithering { background-image: conic-gradient(var(--smw-border) 25%, transparent 0 50%, var(--smw-border) 0 75%, transparent 0); background-size: 8px 8px; }
.effect-choices .fluted-glass { background-image: repeating-linear-gradient(90deg, transparent 0 2px, var(--smw-border) 5px, transparent 8px); }
.effect-choices .paper-texture { background-image: repeating-linear-gradient(37deg, transparent 0 3px, var(--smw-border) 3px 4px); }
.effect-choices .halftone-dots { background-image: radial-gradient(var(--smw-border) 32%, transparent 36%); background-size: 8px 8px; }
.effect-choices .lens-distortion { background-image: radial-gradient(circle, transparent 22%, var(--smw-border) 24% 28%, transparent 30% 46%, var(--smw-border) 48% 52%, transparent 54%); }
.image-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.image-source-thumbnail { width: 48px; height: 30px; overflow: hidden; border: 1px solid var(--smw-border); border-radius: 7px; background: var(--smw-bg-input); }
.image-source-thumbnail img { display: block; width: 100%; height: 100%; object-fit: cover; }
.image-source-row > .image-source-heading { gap: 2px; }
.image-source-heading strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--smw-font-nav); }
.image-source-row .image-source-heading small { max-width: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.image-source-row .image-actions { gap: 5px; }
.image-source-row .image-actions button { min-height: 28px; padding: 0 var(--background-action-padding); white-space: nowrap; }
.source-selector + .background-color-row,
.background-color-row + .setting-row { border-top: 1px solid var(--smw-border); }
.image-actions button:disabled, .segments button:disabled { opacity: .45; cursor: default; }
.folia-group .setting-row { min-height: 52px; padding: 12px 15px; flex-wrap: wrap; }
.folia-group > :is(.image-source-row, .background-color-row) {
 --background-action-padding: 6px;
 min-height: 56px;
 padding: 7px 15px;
}
.folia-group > :is(.image-source-row, .background-color-row) {
 display: grid;
 grid-template-columns: 48px minmax(0, 1fr) auto;
 align-items: center;
 gap: 9px;
}
.segments { display: flex; flex: 1; overflow: hidden; border: 1px solid var(--smw-border); border-radius: var(--button-radius, 8px); background: var(--smw-bg-input); }
.segments button { flex: 1 1 0; min-width: 0; min-height: 35px; border: 0; border-radius: 0; background: transparent; overflow-wrap: anywhere; }
.segments button + button { border-inline-start: 1px solid var(--smw-border); }
.segments button:focus-visible { outline-offset: -2px; }
.segments button[aria-pressed=true] { background: var(--smw-bg-selected); color: var(--smw-text-primary); }
.folia-group .source-selector { display: grid; gap: 8px; }
.source-selector > span { flex: none; white-space: nowrap; }
.source-selector .segments { min-width: 0; }
.source-selector .segments button { padding-inline: 6px; }
.folia-group .layout-row {
 display: grid;
 grid-template-columns: minmax(0, 1fr);
 justify-content: stretch;
 align-items: stretch;
 gap: 9px;
}
button{border:1px solid var(--smw-border);border-radius:7px;padding:6px 10px;background:var(--smw-bg-input);color:var(--smw-text-primary);font: var(--smw-font-control);cursor:pointer}.setting-row small{max-width:200px;overflow-wrap:anywhere}
</style>
