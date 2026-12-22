<script setup lang="ts">
import { computed, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import { useArtworkResources } from '../../../composables/useArtworkResource';
import { buildMonetDriftTrack } from './folia/monetBackgroundDrift';
import { getMonetPicture, monetPictureKey } from './monetPicture';
import type { MonetBackgroundTuning,Theme } from './folia/types';
import type { LyricsBackgroundSettings } from '../types/background';
import { useBackgroundVideo } from './useBackgroundVideo';
const props=defineProps<{source:string;coverUrl?:string|null;video?:boolean;solidColor?:string;tuning:MonetBackgroundTuning;theme:Theme;paused:boolean;reduced:boolean;crop?:Pick<LyricsBackgroundSettings,'positionX'|'positionY'|'scale'>}>();
const emit=defineEmits<{error:[message:string]}>();
const picture=ref(''),drift=ref<HTMLElement>();
useBackgroundVideo(useTemplateRef<HTMLVideoElement>('videoElement'), () => props.video ? props.source : null, () => props.paused);
const artworkResources = useArtworkResources();
const coverWash = useArtworkDominantColor(() => props.coverUrl, () => props.tuning.backgroundWashColorMode === 'cover');
const paintTuning = computed(() => props.tuning.backgroundWashColorMode === 'cover' ? {
 ...props.tuning,
 backgroundWashColorMode: coverWash.value ? 'custom' as const : 'none' as const,
 backgroundWashCustomColor: coverWash.value || props.tuning.backgroundWashCustomColor,
} : props.tuning);
const imageStyle = computed(() => {
 const x = Math.max(0, Math.min(100, (props.crop?.positionX ?? 50) + props.tuning.backgroundHalfPaneOffsetX));
 const y = props.crop?.positionY ?? 50;
 const position = `${x}% ${y}%`;
 const fallback = !picture.value && !props.video && !props.solidColor;
 const url = picture.value || (fallback ? props.source : '');
 return {
  backgroundImage: url ? `url(${JSON.stringify(url)})` : 'none',
  filter: fallback ? `blur(${props.tuning.backgroundBlurPx}px) saturate(${props.tuning.backgroundSaturation}) grayscale(${props.tuning.backgroundGrayscale})` : undefined,
  backgroundPosition: position,
  objectPosition: position,
  transformOrigin: position,
  transform: fallback ? `scale(${(props.crop?.scale ?? 1) * (1 + props.tuning.backgroundBlurPx / 500)})` : props.crop ? `scale(${props.crop.scale})` : undefined,
 };
});
const filteredMediaStyle = computed(() => ({
 ...imageStyle.value,
 filter: `blur(${props.tuning.backgroundBlurPx}px) saturate(${props.tuning.backgroundSaturation}) grayscale(${props.tuning.backgroundGrayscale})`,
 transform: `scale(${(props.crop?.scale ?? 1) * (1 + props.tuning.backgroundBlurPx / 500)})`,
}));
const paneStyle = computed(() => {
 if (!props.solidColor || props.tuning.backgroundLayout !== 'half-pane-gradient') return undefined;
 const offset = props.tuning.backgroundHalfPaneOffsetX;
 const fade = props.tuning.backgroundBlurPx / 3;
 return {
  right: `${35 - offset * .35}%`,
  maskImage: `linear-gradient(90deg, #000 ${48 - fade}%, #000b 74%, transparent 100%)`,
 };
});
const washStyle = computed(() => ({
 backgroundColor: paintTuning.value.backgroundWashColorMode === 'custom'
  ? paintTuning.value.backgroundWashCustomColor : props.theme.accentColor,
 opacity: paintTuning.value.backgroundWashColorMode === 'none' ? 0 : props.tuning.backgroundWash,
}));
const overlayStyle = computed(() => ({
 background: `linear-gradient(90deg, ${props.theme.accentColor}, ${props.theme.backgroundColor} 44%, ${props.theme.primaryColor})`,
 opacity: props.tuning.backgroundOverlayOpacity,
}));
function replacePicture(url = '') {
 const previous = picture.value;
 picture.value = url;
 if (previous) URL.revokeObjectURL(previous);
}

const pictureSource = () => props.video ? '' : props.source;
const pictureKey = () => props.video ? '' : monetPictureKey(props.source, paintTuning.value, props.theme);
watch([pictureSource, pictureKey], ([source, key], [previousSource], cleanup) => {
 if (!source) {
  // Artwork can briefly be empty while a track changes. Keep the last painted
  // background until its replacement has been processed and decoded.
  emit('error', '');
  return;
 }
 let current = true;
 async function loadPicture() {
  let url = '';
  try {
   const result = await getMonetPicture(key, source, paintTuning.value, props.theme,
    artworkResources ? url => artworkResources.samplingSource(url) : undefined);
   if (!current) return;
   url = URL.createObjectURL(result);
   const processed = new Image();
   processed.src = url;
   await processed.decode();
   if (!current) return;
   replacePicture(url);
   emit('error', '');
  } catch (error) {
   if (current) {
    replacePicture();
    emit('error', String(error));
   }
  } finally {
   if (url && picture.value !== url) URL.revokeObjectURL(url);
  }
 }
 const timer = source === previousSource && picture.value ? setTimeout(loadPicture, 180) : undefined;
 cleanup(() => {
  current = false;
  clearTimeout(timer);
 });
 if (timer === undefined) void loadPicture();
}, { immediate: true });
watch([drift,()=>props.tuning.backgroundDriftEnabled,()=>props.tuning.backgroundDriftStrength,()=>props.reduced],([node,enabled,strength,reduced],_,cleanup)=>{
 if(!node||!enabled||reduced)return;const track=buildMonetDriftTrack(strength);const animation=node.animate(track.keyframes,{duration:track.durationMs,iterations:Infinity,easing:'linear'});if(props.paused)animation.pause();cleanup(()=>animation.cancel());
},{immediate:true});
watch([()=>props.paused,drift,picture],()=>{for(const animation of drift.value?.getAnimations()??[])props.paused?animation.pause():animation.play();},{flush:'post'});
onUnmounted(() => replacePicture());
</script>
<template>
 <div class="monet" :style="{backgroundColor:theme.backgroundColor}">
  <div class="image-pane" :class="{half:tuning.backgroundLayout==='half-pane-gradient'}" :style="paneStyle">
   <div ref="drift" class="drift">
    <template v-if="video || solidColor">
     <video v-if="video" ref="videoElement" class="wallpaper-video" :src="source" :style="filteredMediaStyle" loop muted playsinline />
     <div v-else class="solid-fill" :style="{ ...filteredMediaStyle, backgroundColor: solidColor }" />
     <div class="video-wash" :style="washStyle" />
     <div class="video-overlay" :style="overlayStyle" />
     <div v-if="tuning.backgroundStreaksEnabled" class="video-streaks" />
    </template>
    <div v-else class="image" :style="imageStyle" />
   </div>
  </div>
  <div v-if="tuning.backgroundLayout==='half-pane-gradient'" class="readability" :style="{background:`linear-gradient(90deg,transparent,${theme.backgroundColor})`}"/>
 </div>
</template>
<style scoped>
.monet,.image-pane,.drift,.image,.readability{position:absolute;inset:0}.monet,.image-pane{overflow:hidden;pointer-events:none}.image{background-size:cover;background-repeat:no-repeat;transition:background-image .3s}.image-pane.half{right:35%;mask-image:linear-gradient(90deg,#000 0%,#000000ef 48%,#00000075 74%,transparent 100%)}.drift{will-change:transform}
.drift { isolation: isolate; }
.wallpaper-video, .solid-fill, .video-wash, .video-overlay, .video-streaks { position: absolute; inset: 0; width: 100%; height: 100%; }
.wallpaper-video { object-fit: cover; }
.video-wash { mix-blend-mode: color; }
.video-streaks { background: repeating-linear-gradient(90deg, transparent 0 31px, rgb(128 128 128 / .14) 31px 32px); }
</style>
