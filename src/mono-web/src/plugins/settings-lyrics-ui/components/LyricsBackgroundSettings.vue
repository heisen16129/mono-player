<script setup lang="ts">
import ThemeBackground from '../../ui-layout/components/ThemeBackground.vue';
import { SlotOutlet } from '../../ui-slots/renderer';
import { lyricsBackgroundSectionSlots as slots } from '../registerStyleTab';
import LyricsSettingSlider from './LyricsSettingSlider.vue';
import LyricsAnimationSettings from './LyricsAnimationSettings.vue';
import { useLyricsRendererSettings } from '../../lyrics-renderers/useSettings';
import type { PluginConfigValue } from '../../../types/plugin';
import { computed, ref } from 'vue';
import { lyricsBackgrounds } from '../../lyrics-renderers/backgrounds/registry';
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import { useConfiguredBackground } from '../../../composables/useBackgroundResource';
import FoliaBackgroundTuning from './FoliaBackgroundTuning.vue';
import StyledLyricsBackground from '../../lyrics-renderers/backgrounds/StyledLyricsBackground.vue';
import LyricsBackgroundLayer from '../../lyrics-renderers/components/LyricsBackgroundLayer.vue';
import { backgroundModes, foliaMediaSource, type TuningMode } from '../../lyrics-renderers/backgrounds/settings';
import { defaultAppearance, type LyricsAppearancePatch } from '../../lyrics-renderers/appearance';
import type { LyricsRendererBackgroundContext } from '../../lyrics-renderers/types/lyricsRenderer';
const props = defineProps<{coverUrl:string;save:(patch:LyricsAppearancePatch)=>Promise<boolean>}>();
const {settings,mediaFor,mediaProfile,whenSaved}=useLyricsAppearance();
const sources=computed(()=>({monet:foliaMediaSource('monet',settings.value.backgrounds,mediaFor('monet').wallpaperProjectId),nomand:foliaMediaSource('nomand',settings.value.backgrounds,mediaFor('nomand').wallpaperProjectId)}));
function useTileMedia(mode:'monet'|'nomand') {
 const background=computed(()=>mediaFor(mode));
 const slot=computed(()=>{const value=background.value;if(sources.value[mode]!=='wallpaper')return null;if(value.wallpaperPreviewPath)return 'wallpaperPreview';return value.wallpaperProjectType==='image'&&value.wallpaperMediaPath?'wallpaperMedia':null;});
 const wallpaper=useConfiguredBackground(()=>slot.value,()=>slot.value==='wallpaperPreview'?background.value.wallpaperPreviewPath:background.value.wallpaperMediaPath,whenSaved,()=>true,()=>mediaProfile(mode));
 const coverColor=useArtworkDominantColor(()=>props.coverUrl,()=>sources.value[mode]==='color'&&background.value.colorMode==='cover'&&!background.value.coverColor);
 return {background,wallpaper,coverColor};
}
const tileMedia={monet:useTileMedia('monet'),nomand:useTileMedia('nomand')};
function tileBackground(mode:'monet'|'nomand'):LyricsRendererBackgroundContext|undefined {
 const source=sources.value[mode];if(source!=='color'&&source!=='wallpaper')return;const {background,wallpaper,coverColor}=tileMedia[mode],value=background.value;
 return {...value,source,color:value.colorMode==='cover'?value.coverColor||coverColor.value||value.color:value.color,mediaUrl:source==='wallpaper'?wallpaper.url.value||null:null,mediaKind:'image',wallpaperProjectType:'preview',monetTuning:mode==='monet'?settings.value.backgrounds.monet:undefined,nomandTuning:mode==='nomand'?settings.value.backgrounds.nomand:undefined};
}
const { activeRenderer, activeRendererConfig, saveLyricsRendererConfig } = useLyricsRendererSettings();
const nativeDefault = computed(() => {
 if (settings.value.backgroundMode === "home") return false;
 const key = activeRenderer.value?.defaultBackgroundConfigKey;
 return key !== undefined && activeRendererConfig.value[key] === true;
});
async function configureBackground(key: string, value: PluginConfigValue) {
 if (activeRenderer.value) await saveLyricsRendererConfig(activeRenderer.value.id, { ...activeRendererConfig.value, [key]: value });
}
async function selectStockBackground(patch: LyricsAppearancePatch) {
 const renderer = activeRenderer.value;
 const config = { ...activeRendererConfig.value };
 if (!await props.save(patch)) return;
 const key = renderer?.defaultBackgroundConfigKey;
 if (renderer && key && config[key] !== false) {
  try { await saveLyricsRendererConfig(renderer.id, { ...config, [key]: false }); }
  catch (cause) { backgroundSelectionError.value = '无法保存插件背景选择，请重试。'; console.warn(cause); }
 }
}
// Older saves retain the same renderer mode and URL list; only the settings tile is shared.
const selectedBackgroundType = computed(() => settings.value.backgroundMode === 'url' ? 'sora' : settings.value.backgroundMode);
const backgroundSelectionError = ref('');
function selectBackgroundType(mode: typeof backgroundModes[number]['id']) {
 backgroundSelectionError.value = '';
 if (mode === 'home') return props.save({ backgroundMode: mode });
 if (mode === 'sora' && !nativeDefault.value && selectedBackgroundType.value === mode) return;
 return selectStockBackground({ backgroundMode: mode, ...(mode==='sora'?{backgrounds:{sora:{...settings.value.backgrounds.sora,backgroundSource:'empty'}}}:{}) });
}
async function selectDefaultBackground() {
 backgroundSelectionError.value = '';
 const key = activeRenderer.value?.defaultBackgroundConfigKey;
 if (key) {
  try {
   if (settings.value.backgroundMode === 'home' && !await props.save({ backgroundMode: 'common' })) return;
   await configureBackground(key, true);
  }
  catch (cause) { backgroundSelectionError.value = '无法保存插件背景选择，请重试。'; console.warn(cause); }
  return;
 }
}
const contribution=computed(()=>lyricsBackgrounds.get(settings.value.backgroundMode));
function contributionSliderValue(id: string, key: string, initial: number) {
 return settings.value.backgroundOptions?.[id]?.[key] ?? initial;
}
const tiles=computed(()=>({monet:tileBackground('monet'),nomand:tileBackground('nomand')}));
</script>
<template>
 <div class="shared-settings">
  <details class="lyrics-settings-card" open><summary>背景类型</summary>
  <div class="background-tiles">
   <button v-for="mode in backgroundModes" :key="mode.id" :aria-pressed="selectedBackgroundType===mode.id && !nativeDefault" @click="selectBackgroundType(mode.id)">
    <span class="picture" :class="mode.id" aria-hidden="true">
     <ThemeBackground v-if="mode.id==='home'" />
     <LyricsBackgroundLayer v-else-if="(mode.id==='monet'||mode.id==='nomand')&&tiles[mode.id]" :background="tiles[mode.id]!" :cover-url="coverUrl" />
     <StyledLyricsBackground v-else-if="mode.id==='monet'||mode.id==='nomand'||mode.id==='sora'" :cover-url="coverUrl" :settings="{...settings,backgroundMode:mode.id}" paused thumbnail />
     <template v-else>{{ ({common:'◯ △',latent:'◌'})[mode.id] }}</template>
    </span>
    {{ mode.name }}
   </button>
   <button v-for="item in lyricsBackgrounds.values()" :key="item.id" :aria-pressed="settings.backgroundMode===item.id" @click="selectStockBackground({backgroundMode:item.id})"><span class="picture" aria-hidden="true">◌</span>{{item.name}}</button>
   <SlotOutlet :name="slots.types + '.rows'" :slot-props="{ mode: settings.backgroundMode, coverUrl,
     rendererId: activeRenderer?.id, defaultBackgroundSelected: nativeDefault,
     selectDefaultBackground }" />
  </div>
  <SlotOutlet v-if="settings.backgroundMode!=='home'" :name="slots.types" :slot-props="{ mode: settings.backgroundMode, coverUrl }" />
  </details>
  <details v-if="!nativeDefault && contribution?.numberOptions" :key="contribution.id" class="lyrics-settings-card">
   <summary>{{ contribution.name }}</summary>
   <div class="appearance-rows">
    <LyricsSettingSlider v-for="(option, key) in contribution.numberOptions" :key="key"
     :label="option.label" :min="option.min" :max="option.max" :step="option.step" :default-value="option.default"
     :value="contributionSliderValue(contribution.id, key, option.default)"
     @change="save({ backgroundOptions: { [contribution.id]: { ...settings.backgroundOptions?.[contribution.id], [key]: $event } } })" />
   </div>
  </details>
  <details v-if="!nativeDefault && settings.backgroundMode==='common'" class="lyrics-settings-card">
   <summary>通用背景</summary>
   <div class="appearance-rows">
    <div class="appearance-switches">
     <button type="button" role="switch" :aria-checked="settings.vignette" @click="save({ vignette: !settings.vignette })">暗角</button>
     <button type="button" role="switch" :aria-checked="settings.geometric" @click="save({ geometric: !settings.geometric })">几何背景</button>
     <button type="button" role="switch" :aria-checked="settings.coverColors" @click="save({ coverColors: !settings.coverColors })">加入封面颜色</button>
    </div>
    <LyricsSettingSlider v-if="settings.coverColors" label="封面颜色不透明度" :value="settings.coverOpacity" :min="0" :max="1" :step=".05"
    :display-value="Math.round(settings.coverOpacity * 100) + '%'" :default-value="defaultAppearance.coverOpacity" @change="save({ coverOpacity: $event })" />
    <SlotOutlet :name="slots.common + '.rows'" :slot-props="{ mode: settings.backgroundMode, coverUrl }" />
   </div>
   <SlotOutlet :name="slots.common" :slot-props="{ mode: settings.backgroundMode, coverUrl }" />
  </details>
  <FoliaBackgroundTuning v-else-if="!nativeDefault&&['latent','monet','nomand','sora'].includes(selectedBackgroundType)" :mode="selectedBackgroundType as TuningMode" :cover-url="coverUrl" :save="save" />
  <LyricsAnimationSettings v-if="nativeDefault" background-only :configure="configureBackground" />
  <p v-if="backgroundSelectionError" role="status">{{ backgroundSelectionError }}</p>
  <SlotOutlet v-if="settings.backgroundMode!=='home'" :name="slots.sections" :slot-props="{ mode: settings.backgroundMode, coverUrl }" />
 </div>
</template>
<style scoped>
@import './lyricsSharedSettings.css';
@import './lyricsAppearanceControls.css';
.picture { position: relative; overflow: hidden; isolation: isolate; }
/* Draw the effect on a larger surface, then shrink the result to keep fine details. */
.picture.nomand :deep(.folia-background),
.picture.nomand :deep(.lyrics-background-layer) {
 inset: 0 auto auto 0;
 width: 400%;
 height: 400%;
 transform: scale(.25);
 transform-origin: top left;
}
.background-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:2px}.background-tiles button{display:grid;gap:8px;padding:0;border:0;background:none;font: var(--smw-font-control);color:var(--smw-text-secondary);cursor:pointer}.background-tiles button[aria-pressed=true]{color:var(--smw-text-primary);font-weight: var(--smw-font-weight-semibold);}.background-tiles button[aria-pressed=true] .picture{outline:2px solid var(--smw-button-primary);outline-offset:2px}.picture{display:grid;place-items:center;aspect-ratio:1.6;width:100%;border-radius:7px;background-size:cover;background-position:center;color:var(--smw-text-primary);font-size:22px}.latent{background:conic-gradient(from 40deg,#25324b,#b68b99,#456567,#25324b);color:#fff}.sora{background:#10131c;color:#d6c39e}.common{background:radial-gradient(ellipse at 20% 20%,var(--smw-bg-selected),var(--smw-bg-panel));color:var(--smw-button-primary)}
</style>
