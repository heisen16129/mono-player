<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useArtworkResources } from '../../../composables/useArtworkResource';
import type { LyricsRendererBackgroundContext } from '../types/lyricsRenderer';
import type { BackgroundEngine } from './paperEngine';
import type { NomandBackgroundTuning, Theme } from './folia/types';
import { useBackgroundVideo } from './useBackgroundVideo';

const props = defineProps<{ background: LyricsRendererBackgroundContext; tuning: NomandBackgroundTuning; theme: Theme; suspended?: boolean }>();
const artworkResources = useArtworkResources();
const host = ref<HTMLElement>();
const decoded = ref<HTMLVideoElement>();
const rendered = ref(false);
const native = computed(() => props.background.wallpaperProjectType === 'scene' && props.background.source === 'wallpaper');
const videoUrl = computed(() => props.background.source === 'wallpaper' && props.background.mediaKind === 'video' ? props.background.mediaUrl : null);
const video = useTemplateRef<HTMLVideoElement>('video');
useBackgroundVideo(video, () => videoUrl.value, () => Boolean(props.suspended));
const sceneUrl = computed(() => native.value ? props.background.wallpaperFrameUrl : undefined);
const key = computed(() => {
 const { overlayEnabled, overlayOpacity, ...effect } = props.tuning;
 const { source, color, mediaUrl, positionX, positionY, scale } = props.background;
 return JSON.stringify([source, color, mediaUrl, positionX, positionY, scale, effect, props.theme, native.value]);
});

watch([host, key, decoded, sceneUrl], async ([node, , readyVideo, frameUrl], _, cleanup) => {
 let current = true;
 let engine: BackgroundEngine | undefined;
 let timer = 0;
 let videoFrame = 0;
 cleanup(() => {
  current = false;
  window.clearTimeout(timer);
  if (videoFrame) readyVideo?.cancelVideoFrameCallback(videoFrame);
  engine?.dispose();
 });
 rendered.value = false;
 const { source, color, mediaUrl } = props.background;
 if (!node || (videoUrl.value && !readyVideo)) return;
 if (!frameUrl && (native.value || (source !== 'color' && !mediaUrl))) return;
 try {
  const api = await import('./paperEngine');
  if (!current) return;
  if (frameUrl) {
   const noise = await api.noiseTexture();
   if (!current) return;
   let frame = 0;
   let update: ((image: HTMLImageElement) => void) | undefined;
   const sample = async () => {
    let delay = 50;
    if (!document.hidden) {
     const image = await api.loadImage(`${frameUrl}?frame=${++frame}`).catch(() => null);
     if (!current) return;
     if (image) {
      try {
       if (update) update(image);
       else {
        const renderer = api.nomandEngine(node, image, props.tuning, props.theme, noise, props.background, true);
        engine = renderer;
        update = renderer.updateFrame;
       }
      } catch (error) {
       console.warn('漫游场景效果加载失败', error);
       engine?.dispose();
       engine = undefined;
       return;
      }
     } else delay = 200;
    } else delay = 250;
    timer = window.setTimeout(sample, delay);
   };
   void sample();
   return;
  }
  let imageUrl = mediaUrl ?? '';
  if (source === 'color' || readyVideo) {
   const canvas = document.createElement('canvas');
   canvas.width = readyVideo?.videoWidth || 1;
   canvas.height = readyVideo?.videoHeight || 1;
   const context = canvas.getContext('2d');
   if (!context) return;
   if (readyVideo) context.drawImage(readyVideo, 0, 0);
   else { context.fillStyle = color; context.fillRect(0, 0, 1, 1); }
   imageUrl = canvas.toDataURL();
  } else if (artworkResources) {
   imageUrl = await artworkResources.samplingSource(imageUrl);
   if (!current) return;
  }
  const [image, noise] = await Promise.all([api.loadImage(imageUrl), api.noiseTexture()]);
  if (!current) return;
  const renderer = api.nomandEngine(node, image, props.tuning, props.theme, noise,
   source === 'color' ? undefined : props.background, Boolean(readyVideo));
  engine = renderer;
  if (readyVideo && renderer.updateFrame) {
   const update = renderer.updateFrame;
   const draw = () => {
    if (!current) return;
    try {
     update(readyVideo);
     videoFrame = readyVideo.requestVideoFrameCallback(draw);
    } catch (error) {
     console.warn('漫游视频效果加载失败', error);
     rendered.value = false;
     renderer.dispose();
     engine = undefined;
    }
   };
   videoFrame = readyVideo.requestVideoFrameCallback(draw);
  }
  rendered.value = true;
 } catch (error) {
  if (current) console.warn('漫游背景效果加载失败', error);
 }
}, { flush: 'post' });

watch(video, () => { decoded.value = undefined; }, { flush: 'sync' });
</script>

<template>
 <div class="nomand-media" :style="{ backgroundColor: native ? 'transparent' : background.source === 'color' ? background.color : theme.backgroundColor }">
  <video v-if="videoUrl" :key="videoUrl" ref="video" :src="videoUrl" :class="{ rendered }"
   crossorigin="anonymous" loop muted playsinline @loadeddata="decoded = video ?? undefined" />
  <img v-else-if="background.source === 'wallpaper' && background.mediaUrl && !rendered && !native" :src="background.mediaUrl" alt="">
  <div ref="host" class="shader-host" />
  <div v-if="tuning.overlayEnabled" class="nomand-shade" :style="{ backgroundColor: theme.backgroundColor, opacity: tuning.overlayOpacity }" />
 </div>
</template>

<style scoped>
.nomand-media, .shader-host, .nomand-shade, video, img { position: absolute; inset: 0; width: 100%; height: 100%; }
.nomand-media { overflow: hidden; pointer-events: none; }
video, img { object-fit: cover; }
video.rendered { opacity: 0; }
</style>
