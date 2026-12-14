<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, watchEffect } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { useLyricsAppearance } from '../composables/useLyricsAppearance';
import { useConfiguredBackground } from '../../../composables/useBackgroundResource';
import { useArtworkResources } from '../../../composables/useArtworkResource';
import {parseColorChannels} from './folia/colorMix';
import { useBackgroundTheme } from './useBackgroundTheme';
import type { LyricsAppearance } from '../appearance';
import type { BackgroundEngine } from './paperEngine';
import LyricsCommonBackground from '../components/LyricsCommonBackground.vue';
import MonetBackground from './MonetBackground.vue';
import { activeIsolatedBackgrounds, lyricsBackgrounds } from './registry';
const props=withDefaults(defineProps<{coverUrl:string|null;settings:LyricsAppearance;paused?:boolean;inPlayer?:boolean;thumbnail?:boolean}>(),{paused:false,inPlayer:true});
const player=usePlayerStore();const theme=useBackgroundTheme();
const artworkResources = useArtworkResources();
const host=ref<HTMLElement>(),error=ref(''),ready=ref(false),reduced=ref(false);
const mode=computed(()=>props.settings.backgroundMode),config=computed(()=>props.settings.backgrounds);
const appearance = useLyricsAppearance();
const background = computed(() => appearance.mediaFor(mode.value));
const media=useConfiguredBackground(()=>background.value.mediaPath&&background.value.mediaKind==='image'?'media':null,
 ()=>background.value.mediaPath,appearance.whenSaved,()=>true,()=>appearance.mediaProfile(mode.value));
const crop = computed(() => {
 const custom = mode.value === 'monet' ? config.value.monet.backgroundSource === 'uploaded-global'
  : mode.value === 'nomand' && config.value.nomand.imageSource === 'uploaded-global';
 const { mediaPath, mediaKind, positionX, positionY, scale } = background.value;
 if (custom && mediaPath && mediaKind === 'image' && !media.error.value) return { positionX, positionY, scale };
});
const source=computed(()=>{
 const custom=mode.value==='monet'?config.value.monet.backgroundSource==='uploaded-global':config.value.nomand.imageSource==='uploaded-global';
 const { mediaPath, mediaKind } = background.value;
 if (custom && mediaPath && mediaKind === 'image' && !media.error.value) {
  return media.url.value;
 }
 return (custom?media.url.value||props.coverUrl:props.coverUrl||media.url.value)??'';
});
const soraColor=computed(()=>{const c=parseColorChannels(theme.value.backgroundColor);return c&&(c.r+c.g+c.b)>384?'#ffffff':'#000000';});
const selectedUrl=computed(()=>config.value.urls.find(item=>item.id===config.value.selectedUrl));
const overlay=computed(()=>mode.value==='nomand'?config.value.nomand:mode.value==='latent'?config.value.latent:null);
const contributed = computed(() => lyricsBackgrounds.get(mode.value));
watchEffect((cleanup) => {
 const entry = contributed.value;
 if (!entry?.isolated || !props.inPlayer) return;
 activeIsolatedBackgrounds.add(entry.id);
 cleanup(() => { activeIsolatedBackgrounds.delete(entry.id); });
});
const showContribution = computed(() => Boolean(contributed.value)
 && (!contributed.value?.isolated || !props.inPlayer || activeIsolatedBackgrounds.has(contributed.value.id)));
const contributionOptions = computed(() => Object.fromEntries(Object.entries(contributed.value?.numberOptions ?? {}).map(([key, option]) => {
 const value = props.settings.backgroundOptions?.[contributed.value!.id]?.[key] ?? option.default;
 return [key, Number.isFinite(value) ? Math.min(option.max, Math.max(option.min, value)) : option.default];
})));
let engine: BackgroundEngine | undefined;
let levels: number[] = [];
const usesAudio = computed(() => {
  if (props.thumbnail || props.paused || reduced.value || !ready.value) return false;
  if (mode.value === 'latent') return props.inPlayer || !config.value.latent.dynamicOnlyInPlayer;
  return props.settings.geometric && !['monet', 'nomand', 'sora', 'url'].includes(mode.value);
});
watch([usesAudio, () => player.getPlaybackService()], ([enabled, playback], _, cleanup) => {
  if (!enabled || !playback) return;
  const stop = playback.subscribeSpectrum({ bandCount: 5 }, bands => {
    levels = bands.map(band => band.level);
  });
  cleanup(() => { stop(); levels = []; });
});
onMounted(()=>{
 if (props.thumbnail) return;
 const query=matchMedia('(prefers-reduced-motion: reduce)');reduced.value=query.matches;const change=()=>{reduced.value=query.matches;};query.addEventListener('change',change);stopMotion=()=>query.removeEventListener('change',change);
 const observer=new ResizeObserver(entries=>{ready.value=entries.some(e=>e.contentRect.width>0&&e.contentRect.height>0);});if(host.value)observer.observe(host.value);stopResize=()=>observer.disconnect();
});
let stopResize:(()=>void)|undefined,stopMotion:(()=>void)|undefined;
// Settings normalization can recreate tuning objects even when their values stay the same.
const engineKey = computed(() => {
 if (mode.value === 'nomand') return JSON.stringify([mode.value, source.value, crop.value, config.value.nomand, theme.value]);
 if (mode.value === 'latent') return JSON.stringify([mode.value, props.coverUrl, config.value.latent, theme.value, reduced.value, props.inPlayer]);
 if (mode.value === 'sora') return JSON.stringify([mode.value, config.value.sora.blank, theme.value, reduced.value]);
 return mode.value;
});
watch([host,engineKey],(_,__,cleanup)=>{
 let current=true;let local:BackgroundEngine|undefined;let pendingNode:HTMLElement|undefined;
 cleanup(()=>{current=false;clearTimeout(timer);if(local&&local!==engine){local.dispose();local=undefined;}pendingNode?.remove();pendingNode=undefined;});
 const timer=setTimeout(async()=>{
  error.value='';const hostNode=host.value;
  if(!hostNode||!['sora','latent','nomand'].includes(mode.value)||mode.value==='sora'&&config.value.sora.blank){engine?.dispose();engine=undefined;return;}
  if(mode.value==='nomand'&&!source.value)return;
  const node=document.createElement('div');
  pendingNode=node;
  Object.assign(node.style,{position:'absolute',inset:'0',opacity:'0'});
  hostNode.appendChild(node);
  try{
   if(mode.value==='sora'){
    if(config.value.sora.blank)return;const target=document.createElement('canvas');Object.assign(target.style,{position:'absolute',inset:'0',width:'100%',height:'100%'});node.appendChild(target);
    const {soraEngine}=await import('./soraEngine');if(!current){target.remove();return;}try{const instance=soraEngine(target,{...theme.value,backgroundColor:soraColor.value},props.paused||reduced.value);local={pause:instance.pause,dispose:()=>{instance.dispose();target.remove();}};}catch(cause){target.remove();throw cause;}
   }else{
    const api=await import('./paperEngine');if(!current)return;
    if(mode.value==='nomand'){
     if(!source.value){error.value='请选择一张背景图片，或播放带封面的歌曲。';return;}
     const imageUrl = artworkResources ? await artworkResources.samplingSource(source.value) : source.value;
     if (!current) return;
     const [image,noise]=await Promise.all([api.loadImage(imageUrl),api.noiseTexture()]);if(!current)return;local=api.nomandEngine(node,image,config.value.nomand,theme.value,noise,crop.value);
    }else{
     const {extractRepresentativeColors}=await import('./folia/colorExtractor');
     if (!current) return;
     const cover = props.coverUrl;
     let palette: string[] = [];
     if (cover) {
      try {
       const url = artworkResources ? await artworkResources.samplingSource(cover) : cover;
       if (!current) return;
       palette = await extractRepresentativeColors(url, 6);
      } catch (error) {
       if (current) console.warn('隐显背景封面取色失败', error);
      }
     }
     if (!current) return;
     local=api.latentEngine(node,config.value.latent,theme.value,palette,()=>levels,props.paused,reduced.value||config.value.latent.dynamicOnlyInPlayer&&!props.inPlayer);
    }
   }
   if(!current){local?.dispose();node.remove();return;}
   const renderer=local;
   if(!renderer){node.remove();return;}
   local={pause:paused=>renderer.pause(paused),dispose:()=>{renderer.dispose();node.remove();}};
   // Keep the published canvas until the replacement has actually drawn.
   await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
   if(!current){local?.dispose();local=undefined;node.remove();return;}
   local?.pause(props.paused||reduced.value);
   const previous=engine;engine=local;node.style.opacity='1';pendingNode=undefined;previous?.dispose();
  }catch(cause){local?.dispose();local=undefined;node.remove();if(current)error.value=`背景加载失败：${String(cause)}`;}
 },120);
},{flush:'post'});
watch([()=>props.paused,reduced],()=>engine?.pause(props.paused||reduced.value));
onUnmounted(()=>{engine?.dispose();engine=undefined;stopMotion?.();stopResize?.();});
</script>
<template>
 <div ref="host" class="folia-background" :style="{backgroundColor:mode==='sora'?soraColor:theme.backgroundColor}" aria-hidden="true">
  <component :is="contributed.component" v-if="showContribution && contributed" :settings="settings" :cover-url="coverUrl" :in-player="inPlayer" :paused="paused || reduced" :options="contributionOptions" />
  <LyricsCommonBackground v-else-if="!['monet','nomand','latent','sora','url'].includes(mode)" :cover-url="coverUrl" :settings="settings" :theme="theme" :audio="()=>levels" :paused="paused||reduced||!ready" />
  <MonetBackground v-else-if="mode==='monet'" :source="source" :cover-url="coverUrl" :theme="theme" :tuning="config.monet" :crop="crop" :paused="paused" :reduced="reduced||thumbnail" @error="error=$event" />
  <iframe v-else-if="mode==='url'&&selectedUrl&&ready" :key="selectedUrl.url" :src="selectedUrl.url" :title="selectedUrl.note||'网页背景'" scrolling="no" sandbox="allow-scripts" referrerpolicy="no-referrer"/>
  <div v-if="overlay?.overlayEnabled" class="shade" :style="{backgroundColor:theme.backgroundColor,opacity:overlay.overlayOpacity}"/>
  <div v-if="mode==='url'" class="shade web-shade"/>
  <p v-if="error&&!thumbnail" class="background-error" role="status">{{error}}</p>
 </div>
</template>
<style scoped>
.folia-background{position:absolute;inset:0;overflow:hidden;pointer-events:none}.folia-background>canvas,.folia-background>iframe,.shade{position:absolute;inset:0;width:100%;height:100%;border:0}.shade{z-index:2}.web-shade{background:linear-gradient(rgba(0,0,0,.15),rgba(0,0,0,.35))}.background-error{position:absolute;inset:auto 12px 12px;z-index:3;max-width:90%;font-size:11px;color:var(--smw-text-secondary);background:var(--smw-bg-panel);padding:8px 12px;border-radius:8px}
</style>
