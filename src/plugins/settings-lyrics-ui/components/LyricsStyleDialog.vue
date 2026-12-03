<script setup lang="ts">
import { sampleCover } from '../sampleCover';
import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { ChevronLeft, Check } from '@lucide/vue';
import { useBaseDialog } from '../../base-dialog/vue';
import { useLyricsRendererSettings } from '../../lyrics-renderers/useSettings';
import { usePlayerStore } from '../../../stores/player';
import { useArtworkResource } from '../../../composables/useArtworkResource';
import { SlotOutlet } from '../../ui-slots/renderer';
import { usePluginContext } from '../../remote-client/vue';
import { lyricsStyleTabSlot } from '../registerStyleTab';
import LyricsStylePreview from './LyricsStylePreview.vue';
import { defaultAppearance, type LyricsAppearance } from '../../lyrics-renderers/appearance';
import { fallbackSettings } from '../../../stores/player/constants';
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
const appearance=useLyricsAppearance();
async function saveAppearance(patch:Parameters<typeof appearance.update>[0]){
 try{await appearance.update(patch);error.value='';return true;}
 catch(cause){console.error('歌词设置保存失败',cause);error.value='歌词设置保存失败，请重试。';return false;}
}
import type { PluginConfigValue } from '../../../types/plugin';
const BaseDialog=useBaseDialog();
const emit = defineEmits<{close:[]}>();
const player=usePlayerStore();
const {activeRenderer,activeRendererId,activeRendererConfig,rendererPlugins,selectLyricsRenderer,saveLyricsRendererConfig}=useLyricsRendererSettings();
const cover=useArtworkResource(()=>player.currentTrack?.associatedArtwork||player.currentTrack?.artwork,()=>player.currentTrack?.coverVersion,()=>player.currentTrack?.id).url;
const registry = usePluginContext()['mono.lyrics-style-tabs'];
const tabs = shallowRef(registry.getSnapshot());
onScopeDispose(registry.subscribe(() => { tabs.value = registry.getSnapshot(); }));
const selectedId = ref('animation');
const visibleTabs = computed(() => tabs.value.filter(item =>
 !item.rendererIds || item.rendererIds.includes(activeRendererId.value)));
const tabFields = computed(() => visibleTabs.value.flatMap(item => item.configFields ?? []));
const tab = computed(() => visibleTabs.value.find(item => item.id === selectedId.value) ?? visibleTabs.value[0]);
const error = ref('');
const emitClose = () => emit('close');
const panelProps = computed(() => {
 switch (tab.value?.id) {
  case 'animation': return { configure, tabFields: tabFields.value };
  case 'background': return { coverUrl: cover.value, save: saveAppearance };
  case 'font': return { save: saveAppearance };
  case 'global': return { onClose: emitClose };
  default: return { rendererId: activeRendererId.value };
 }
});
const canReset = computed(() => ['animation', 'background', 'font'].includes(tab.value?.id ?? '') || Boolean(tab.value?.configFields?.length));
async function resetSection(){
 const configFields = tab.value?.configFields;
 if (configFields?.length) {
  const values = Object.fromEntries((activeRenderer.value?.configSchema?.fields ?? [])
   .filter(field => configFields.includes(field.key)).map(field => [field.key, field.defaultValue]));
  try {
   await saveLyricsRendererConfig(activeRendererId.value, { ...activeRendererConfig.value, ...values });
   error.value = '';
  } catch { error.value = '插件设置重置失败'; }
  return;
 }
 if(tab.value?.id==='animation'){try{
  const defaults = Object.fromEntries(Object.entries(activeRenderer.value?.defaultConfig ?? {}).filter(([key]) =>
    !tabFields.value.includes(key) && !activeRenderer.value?.configSchema?.fields.some(field => field.key === key && field.placement === 'background')));
  await saveLyricsRendererConfig(activeRendererId.value, { ...activeRendererConfig.value, ...defaults });error.value='';
 }catch{error.value='动画设置重置失败';}return;}
 let keys:(keyof LyricsAppearance)[]=[];
 if(tab.value?.id==='font'){
  const {font,customFont,fontScale,fontWeight,opacity}=defaultAppearance;
  await saveAppearance({font,customFont,fontScale,fontWeight,opacity,lyricFontSize:fallbackSettings.lyricFontSize,useThemeLyricColor:true,lyricHighlightColor:'',lyricGlowColor:''});
  return;
 }
 if(tab.value?.id==='background'){
  const key = activeRenderer.value?.defaultBackgroundConfigKey;
  if (key && activeRendererConfig.value[key] === true) {
   try { await saveLyricsRendererConfig(activeRendererId.value, { ...activeRendererConfig.value, [key]: false }); }
   catch { error.value = '背景设置重置失败'; }
   return;
  }
  const mode=appearance.settings.value.backgroundMode;
  if(mode==='url'){await saveAppearance({backgrounds:{selectedUrl:null}});return;}
  if(mode==='common')keys=['vignette','geometric','coverColors','coverOpacity'];
 }
 await saveAppearance(Object.fromEntries(keys.map(key=>[key,defaultAppearance[key]])));
}
async function configure(key:string,value:PluginConfigValue){
 try{await saveLyricsRendererConfig(activeRendererId.value,{...activeRendererConfig.value,[key]:value});error.value='';}catch{error.value='歌词设置保存失败，请重试。';}
}

function focusOption(event: MouseEvent) {
 const target = (event.target as Element).closest<HTMLButtonElement | HTMLInputElement>('button, input[type="checkbox"]');
 if (event.button !== 0 || !target || target.disabled) return;
 event.preventDefault();
 target.focus({ preventScroll: true });
}
</script>
<template>
 <Teleport to="body">
  <BaseDialog class="use-app-theme" label="歌词样式" close-label="关闭歌词样式" panel-class="lyrics-style-dialog" width="min(1240px, calc(100vw - 32px))" max-height="calc(100vh - 40px)" overflow="hidden" :z-index="170" close-on-overlay overlay-background="rgba(0,0,0,.45)" @close="$emit('close')">
   <section class="style-editor">
    <header class="style-editor-titlebar"><button aria-label="返回设置" @click="$emit('close')"><ChevronLeft :size="18"/></button><h2>歌词样式</h2></header>
    <div class="editor-columns">
     <div class="showcase">
      <LyricsStylePreview class="style-preview" :cover-url="cover" :config="activeRendererConfig" :renderer="activeRenderer" />
      <div class="mode-heading">样式 <small>{{rendererPlugins.length}}</small></div>
      <div class="modes" aria-label="歌词样式">
       <button v-for="plugin in rendererPlugins" :key="plugin.id" :aria-pressed="activeRenderer?.id===plugin.id" @click="selectLyricsRenderer(plugin.id)">
        <span class="thumbnail" :class="{ 'accent-thumbnail': plugin.thumbnailAccent }" :style="{ '--thumbnail-accent': plugin.thumbnailAccent }"><img v-if="plugin.thumbnailUrl" class="style-thumbnail-image" :src="plugin.thumbnailUrl" alt=""><template v-else><span v-if="plugin.id==='classic'||plugin.coverThumbnail" class="mini-cover"><img :src="sampleCover" alt=""></span><span class="mini-lines"><i></i><i></i><i></i></span></template><Check v-if="activeRenderer?.id===plugin.id" :size="14" /></span>
        <span>{{plugin.id==='classic'?'Mono':plugin.name}}</span>
       </button>
      </div>
     </div>
     <aside>
      <nav role="tablist" aria-label="样式设置分类"><button v-for="item in visibleTabs" :id="`lyrics-style-${item.id}`" :key="item.id" role="tab" :aria-selected="tab?.id===item.id" aria-controls="lyrics-style-options" @click="selectedId=item.id">{{item.label}}</button><button v-if="canReset" class="reset-section" title="恢复当前分类的默认设置" @click="resetSection">默认</button></nav>
      <div id="lyrics-style-options" class="options settings-folds" role="tabpanel" :aria-labelledby="tab ? `lyrics-style-${tab.id}` : undefined" @mousedown="focusOption">
       <SlotOutlet v-if="tab" :key="activeRenderer?.id" :name="lyricsStyleTabSlot" :entry-key="tab.id" :slot-props="panelProps" />
       <p v-if="error" role="alert">{{error}}</p>
      </div>
     </aside>
    </div>
   </section>
  </BaseDialog>
 </Teleport>
</template>
<style scoped>
@import '../../ui-settings/settingsFolds.css';
@import './lyricsSwitch.css';
.options :deep(.lyrics-settings-card) { border: 1px solid var(--smw-border); }
.base-dialog-overlay { inset: 0; padding: 20px 16px; }
.style-editor-titlebar { cursor: move; user-select: none; }
.editor-columns > aside { min-height: 0; }
.options, .editor-columns { overflow-anchor: none; }
.options, .editor-columns { scrollbar-gutter: stable; }
nav { overflow-x: auto; }
.style-thumbnail-image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
.accent-thumbnail .mini-cover { width: 40%; }
.accent-thumbnail .mini-lines i { border-radius: 4px; }
.accent-thumbnail .mini-lines i:nth-child(2) { background: var(--thumbnail-accent); }
:deep(.base-dialog-head){display:none}.style-editor{padding:20px 24px 24px;background:var(--smw-bg-workspace);color:var(--smw-text-primary)}header{display:flex;align-items:center;gap:12px;margin-bottom:18px}header button{padding:4px;border:0;background:none;color:var(--smw-text-secondary);cursor:pointer}h2{margin:0;font-size:20px;font-weight:650}.editor-columns{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(300px,1fr);gap:32px;height:min(650px,calc(100vh - 154px))}.showcase{display:grid;grid-template-rows:auto auto minmax(0,1fr);min-width:0;min-height:0;container-type:size}.style-preview{box-sizing:border-box;width:min(100%,calc(max(100px,100cqh - 160px) * var(--preview-ratio)))}.mode-heading{margin:20px 0 14px;font-size:13px;font-weight:600;color:var(--smw-text-secondary)}small{font-size:11px;font-weight:400;color:var(--smw-text-secondary)}.mode-heading small{margin-left:5px}.modes{min-height:0;overflow:auto;align-content:start;padding:4px 8px 4px 4px;display:grid;grid-template-columns:repeat(auto-fill,minmax(95px,1fr));gap:16px 12px}.modes>button{border:0;padding:0;background:none;color:var(--smw-text-secondary);font:inherit;font-size:12px;display:grid;gap:8px;cursor:pointer}.thumbnail{position:relative;aspect-ratio:1.6;border:1px solid var(--smw-border);border-radius:9px;display:flex;align-items:center;justify-content:center;gap:10px;padding:12px;background:var(--smw-bg-panel)}.modes button[aria-pressed=true] .thumbnail{outline:2px solid var(--smw-button-primary);outline-offset:2px}.modes button[aria-pressed=true]{color:var(--smw-text-primary)}.thumbnail>svg{position:absolute;right:5px;bottom:5px;color:var(--smw-button-primary)}.mini-cover{width:32%;aspect-ratio:1;background:var(--smw-bg-selected);border-radius:3px;overflow:hidden}.mini-cover img{width:100%;height:100%;object-fit:cover}.mini-lines{width:45%;display:grid;gap:5px}.mini-lines i{height:3px;border-radius:3px;background:var(--smw-text-secondary);opacity:.3}.mini-lines i:nth-child(2){width:85%;background:var(--smw-button-primary);opacity:1}aside{min-width:0;display:flex;flex-direction:column;border-left:1px solid var(--smw-border);padding-left:24px}nav{display:flex;gap:16px;border-bottom:1px solid var(--smw-border);flex-shrink:0}nav button{border:0;border-bottom:2px solid transparent;padding:12px 0;font:inherit;font-size:12px;background:none;color:var(--smw-text-secondary);cursor:pointer;white-space:nowrap}nav .reset-section{margin-left:auto}nav button[aria-selected=true]{border-bottom-color:var(--smw-button-primary);color:var(--smw-text-primary)}.options{overflow:auto;padding:20px 4px 12px 0;display:grid;align-content:start;gap:16px}button:focus-visible{outline:2px solid var(--smw-button-primary);outline-offset:2px}@media(max-width:850px){.editor-columns{grid-template-columns:1fr;height:calc(100vh - 150px);overflow:auto;gap:20px}.showcase{container-type:normal;grid-template-rows:auto auto auto}.style-preview{width:100%}.modes{max-height:240px}aside{border-left:0;border-top:1px solid var(--smw-border);padding-left:0}.options{overflow:visible}.style-editor{padding:16px}.modes{grid-template-columns:repeat(auto-fill,minmax(100px,1fr))}}
</style>
