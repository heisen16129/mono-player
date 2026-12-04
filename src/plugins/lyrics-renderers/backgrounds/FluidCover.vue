<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useArtworkResources } from '../../../composables/useArtworkResource';
import {bakeBlurredCover,drawCover,COVER_CANVAS_WIDTH,COVER_SOURCE_MAX} from './folia/fluidCover';
import type { Theme } from './folia/types';
const props=defineProps<{source:string|null;theme:Theme}>();
const artworkResources = useArtworkResources();
const canvas=ref<HTMLCanvasElement>();let bitmap:ImageBitmap|undefined,blurred:HTMLCanvasElement|null=null,size='',closed=false;
function draw(){const target=canvas.value;if(!target)return;const rect=target.getBoundingClientRect();if(!rect.width||!rect.height)return;const width=COVER_CANVAS_WIDTH,height=Math.round(width*rect.height/rect.width);const next=`${width}:${height}:${rect.width}`;if(size!==next){size=next;blurred=null;}target.width=width;target.height=height;if(bitmap&&!blurred)blurred=bakeBlurredCover(bitmap,width,height,rect.width);drawCover(target,blurred,props.theme.primaryColor,props.theme.secondaryColor);}
watch(() => props.source, async (source, _, cleanup) => {
 let current = true;
 cleanup(() => { current = false; });
 bitmap?.close();
 bitmap = undefined;
 blurred = null;
 size = '';
 draw();
 if (!source) return;
 try {
  const url = artworkResources ? await artworkResources.samplingSource(source) : source;
  if (!current || closed) return;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  if (!current || closed) return;
  const scale = Math.min(1, COVER_SOURCE_MAX / Math.max(image.naturalWidth, image.naturalHeight));
  const next = await createImageBitmap(image, {
   resizeWidth: Math.max(1, Math.round(image.naturalWidth * scale)),
   resizeHeight: Math.max(1, Math.round(image.naturalHeight * scale)),
   resizeQuality: 'high',
  });
  if (!current || closed) { next.close(); return; }
  bitmap = next;
  draw();
 } catch {
  // Keep the theme colours when the cover cannot be read.
 }
}, { immediate: true });
watch(()=>props.theme,draw,{deep:true});let resize:ResizeObserver;
onMounted(()=>{resize=new ResizeObserver(draw);resize.observe(canvas.value!);draw();});onUnmounted(()=>{closed=true;resize?.disconnect();bitmap?.close();});
</script>
<template><canvas ref="canvas" class="fluid-cover"/></template>
<style scoped>.fluid-cover{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}</style>
