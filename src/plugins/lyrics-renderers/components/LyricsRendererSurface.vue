<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue';
import LyricsRendererPlayerBar from './LyricsRendererPlayerBar.vue';
import LyricsBackgroundLayer from './LyricsBackgroundLayer.vue';
import { currentLyricsContext } from '../appearanceSession';
import type { LyricsRendererContext } from '../../../types/lyricsRenderer';
import type { PlayerDockController } from '../../../types/playerDockController';
import { usePlayerStore } from '../../../stores/player';
const props=defineProps<{context:LyricsRendererContext;playerDockController?:PlayerDockController|null;windowBackgroundOpacity?:number;edgeToEdge?:boolean}>();
const isPlayerBarHidden=ref(false);
const player = usePlayerStore();
const autoHidden = ref(false);
const handleLit = ref(false);
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let dimTimer: ReturnType<typeof setTimeout> | undefined;
let pointerInside = false;
let handleHovered = false;
let revealUntil = 0;

function revealControls() {
  clearTimeout(hideTimer);
  clearTimeout(dimTimer);
  handleLit.value = false;
  autoHidden.value = false;
}

function scheduleHide(delay: number) {
  clearTimeout(hideTimer);
  if (!player.settings.autoHideLyricsDock || pointerInside || handleHovered) return;
  hideTimer = setTimeout(() => {
    autoHidden.value = true;
    handleLit.value = true;
    clearTimeout(dimTimer);
    dimTimer = setTimeout(() => { handleLit.value = false; }, 900);
  }, Math.max(delay, revealUntil - performance.now()));
}

function setControlsHovered(hovered: boolean) {
  pointerInside = hovered;
  if (hovered) revealControls();
  else scheduleHide(70);
}

function wakeControls() {
  revealUntil = performance.now() + 900;
  revealControls();
  scheduleHide(900);
}

function enterHandle() {
  handleHovered = true;
  wakeControls();
}

function leaveHandle() {
  handleHovered = false;
  scheduleHide(70);
}

watch(() => player.settings.autoHideLyricsDock, () => {
  handleHovered = false;
  revealUntil = 0;
  revealControls();
  scheduleHide(520);
}, { immediate: true });
watch(isPlayerBarHidden, () => {
  pointerInside = false;
  handleHovered = false;
  wakeControls();
});
onUnmounted(() => {
  clearTimeout(hideTimer);
  clearTimeout(dimTimer);
});
const surfaceStyle=computed(()=>({...(props.windowBackgroundOpacity===undefined?{}:{background:'transparent'}),'--lyrics-player-bar-cover-height':isPlayerBarHidden.value?'0px':'var(--player-height)'}));
let published:LyricsRendererContext|null=null;
watch(()=>props.context,context=>{published={...context,actionMenu:{...context.actionMenu,togglePlayerDock:()=>{isPlayerBarHidden.value=!isPlayerBarHidden.value;}}};currentLyricsContext.value=published;},{immediate:true});
onUnmounted(()=>{if(currentLyricsContext.value===published)currentLyricsContext.value=null;});
</script>
<template>
 <div class="lyrics-renderer-surface" :class="{'native-wallpaper-scene':context.background.source==='wallpaper'&&context.background.wallpaperProjectType==='scene'}" :style="surfaceStyle" @contextmenu.prevent>
  <LyricsBackgroundLayer :background="context.background" :cover-url="context.coverUrl" :window-opacity="windowBackgroundOpacity" />
  <slot name="header" />
  <div class="lyrics-renderer-content" :class="{ 'edge-to-edge': edgeToEdge }"><slot /></div>
  <Transition name="lyrics-player-bar"><LyricsRendererPlayerBar v-if="!isPlayerBarHidden" :context="context" :controller="playerDockController" show-progress :auto-hidden="autoHidden" :set-hovered="setControlsHovered" /></Transition>
  <button v-if="!isPlayerBarHidden && player.settings.autoHideLyricsDock" type="button"
    class="lyrics-player-handle" :class="{ 'is-visible': autoHidden, 'is-lit': handleLit }" :tabindex="autoHidden ? 0 : -1"
    aria-label="展开播放栏" @pointerenter="enterHandle" @pointerleave="leaveHandle"
    @click="wakeControls" @focus="wakeControls">
    <span />
  </button>
  <component v-if="isPlayerBarHidden&&playerDockController?.controlsOutlet" :is="playerDockController.controlsOutlet" name="player.controls" :slot-props="{scene:'lyrics',controller:playerDockController,lyrics:context,progressOnly:true}" />
 </div>
</template>
<style scoped>
.lyrics-player-handle {
  position: absolute;
  z-index: 29;
  left: 50%;
  bottom: 7px;
  transform: translateX(-50%) scale(.96);
  display: grid;
  place-items: center;
  width: min(236px, 80%);
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  opacity: 0;
  cursor: pointer;
  transition: opacity .42s cubic-bezier(.16, 1, .3, 1), transform .42s cubic-bezier(.16, 1, .3, 1);
}
.lyrics-player-handle::before { content: ''; position: absolute; inset: -12px -18px -8px; }
.lyrics-player-handle.is-visible { opacity: .14; }
.lyrics-player-handle.is-visible.is-lit,
.lyrics-player-handle.is-visible:hover,
.lyrics-player-handle:focus-visible { opacity: .82; transform: translateX(-50%) translateY(-2px); }
.lyrics-player-handle span {
  width: min(164px, 80%);
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, .72);
  box-shadow: 0 0 16px rgba(255, 255, 255, .15), inset 0 1px rgba(255, 255, 255, .7);
  transform: scaleX(.88);
  transition: transform .42s cubic-bezier(.16, 1, .3, 1);
}
.lyrics-player-handle.is-lit span { transform: scaleX(1); }
@media (prefers-reduced-motion: reduce) {
  .lyrics-player-handle, .lyrics-player-handle span { transition: none; }
}
.lyrics-renderer-surface{position:relative;display:block;width:100%;height:100%;min-height:0;overflow:hidden;background:var(--smw-lyrics-bg,var(--smw-bg-canvas))}.lyrics-renderer-content{position:relative;width:100%;height:100%;min-height:0;overflow:hidden;padding:18px clamp(28px,5vw,72px) 8px}.lyrics-renderer-content.edge-to-edge{padding:0}.lyrics-player-bar-enter-active,.lyrics-player-bar-leave-active{transition:opacity .2s ease,transform .2s ease}.lyrics-player-bar-enter-from,.lyrics-player-bar-leave-to{opacity:0;pointer-events:none;transform:translateY(100%)}@media(prefers-reduced-motion:reduce){.lyrics-player-bar-enter-active,.lyrics-player-bar-leave-active{transition:opacity 120ms ease}}
</style>
