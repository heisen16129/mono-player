<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { WallpaperWebSession } from '../../lyrics-page-ui/composables/useWallpaperEngineWeb';

const props = defineProps<{ session: WallpaperWebSession; interactive: boolean }>();
const emit = defineEmits<{ ready: []; failed: [] }>();
const frame = ref<HTMLIFrameElement | null>(null);
const origin = computed(() => {
  try {
    const url = new URL(props.session.url);
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && !!url.port
      && !url.username && !url.password && /^[a-f\d]{32}$/.test(props.session.sessionId)
      && url.pathname.startsWith('/' + props.session.sessionId + '/') ? url.origin : '';
  } catch { return ''; }
});
function escapeAttribute(input: string) {
  return input.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
// Static same-origin wrapper limits the nested frame's navigations to the issued local origin.
// The author page itself is cross-origin to both the wrapper and Mono.
const wrapper = computed(() => origin.value
  ? '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; frame-src '
    + origin.value + '/"><style>html,body,iframe{position:absolute;inset:0;width:100%;height:100%;margin:0;border:0;overflow:hidden}</style>'
    + '<iframe title="Wallpaper Engine" sandbox="allow-scripts allow-same-origin" allow="autoplay *" referrerpolicy="no-referrer" src="'
    + escapeAttribute(props.session.url) + '"></iframe>'
  : '');
let timeout = 0;
let paintFrame = 0;
let settled = false;
function receive(event: MessageEvent) {
  if (settled || !origin.value || event.origin !== origin.value || event.source !== frame.value?.contentWindow?.frames[0]
    || event.data?.sessionId !== props.session.sessionId) return;
  if (event.data.type !== 'mono-wallpaper-ready' && event.data.type !== 'mono-wallpaper-failed') return;
  settled = true;
  window.clearTimeout(timeout);
  if (event.data.type === 'mono-wallpaper-ready') {
    // The presentation filters are already mounted. Give the nested
    // page and its composited effects a paint before revealing it.
    paintFrame = requestAnimationFrame(() => {
      paintFrame = requestAnimationFrame(() => emit('ready'));
    });
  } else emit('failed');
}
onMounted(() => {
  if (!origin.value) { emit('failed'); return; }
  window.addEventListener('message', receive);
  timeout = window.setTimeout(() => { settled = true; emit('failed'); }, 10000);
});
onUnmounted(() => {
  settled = true;
  window.clearTimeout(timeout);
  cancelAnimationFrame(paintFrame);
  window.removeEventListener('message', receive);
});
</script>

<template>
  <iframe
    v-if="wrapper"
    ref="frame"
    class="wallpaper-web-surface"
    :class="{ interactive }"
    :srcdoc="wrapper"
    title="Wallpaper Engine"
    sandbox="allow-scripts allow-same-origin"
    allow="autoplay *"
    referrerpolicy="no-referrer"
    :tabindex="interactive ? 0 : -1"
    :inert="!interactive"
    :aria-hidden="!interactive"
  />
</template>

<style scoped>
.wallpaper-web-surface {
  width: 100%; height: 100%; display: block; border: 0; pointer-events: none;
}
.wallpaper-web-surface.interactive { pointer-events: auto; }
</style>
