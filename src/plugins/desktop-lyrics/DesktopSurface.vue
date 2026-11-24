<script setup lang="ts">
import { hostClient } from '../../platform/host';

import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { WindowUnlisten } from '../../platform/window';
import { currentWindow, windowPlatform } from '../../platform/window';
import {
  type DesktopLyricsAction,
} from '../../services/desktopLyrics';
import { useDesktopLyricsCurrentLine } from '../../composables/useDesktopLyricsCurrentLine';
import { useDesktopLyricsLoader } from '../../composables/useDesktopLyricsLoader';
import { useDesktopLyricsRuntimeState } from '../../composables/useDesktopLyricsRuntimeState';
import { useDesktopLyricsWindowPosition } from '../../composables/useDesktopLyricsWindowPosition';
import DesktopLyricsControls from './components/DesktopLyricsControls.vue';
import DesktopLyricsText from './components/DesktopLyricsText.vue';
import { useDesktopStyles } from './styles';
import { useDesktopLyricsAppearance } from '../../composables/useDesktopLyricsAppearance';
import { saveDesktopAppearance } from '../../services/desktopLyricsAppearance';
import { computed } from 'vue';
import {startDesktopPresentationReader} from '../../services/desktopPresentation';
import { useDesktopPresentation,useDesktopControls,useDesktopWindow,useLyricsParser } from '../../plugin-host/ui/context';

const styles = useDesktopStyles();
const selectedStyle = computed(() => styles.resolve(appearance.value.style));
const presentation=useDesktopPresentation();
const desktopWindow=useDesktopWindow();
const controls=useDesktopControls();
const { appearance, appearanceStyle }=useDesktopLyricsAppearance(880,120,size=>{const service=desktopWindow.value;if(!service)throw new Error('Desktop window service is unavailable');return service.resize(size);}, style => styles.resolve(style));
const isLocked = computed(() => appearance.value.locked);
const isShellHovered = ref(false);
const isDragging = ref(false);
let unlistenLyricsUpdate: WindowUnlisten | null = null;
let unlistenWindowMoved: WindowUnlisten | null = null;
let disposed = false;
let hoverTimer: ReturnType<typeof setInterval> | undefined;
let checkingPointer = false;

async function refreshPointerPresence() {
  if (checkingPointer || disposed) return;
  checkingPointer = true;
  try {
    const window = currentWindow;
    const [cursor, position, size] = await Promise.all([windowPlatform.cursorPosition(), window.innerPosition(), window.innerSize()]);
    if (disposed) return;
    const inside = cursor.x >= position.x && cursor.y >= position.y
      && cursor.x < position.x + size.width && cursor.y < position.y + size.height;
    isShellHovered.value = inside;
    if (!inside) finishDrag();
  } catch {
    // Keep the current display if the window is temporarily unavailable.
  } finally {
    checkingPointer = false;
  }
}

const { activeTrack, applyDesktopLyricsState, currentTime, isPlaying, lyricColor, lyricGlowColor, lyricContent, lyricFormat } = useDesktopLyricsRuntimeState();

const { isLoading, lyricLines, stopLyricsLoading } = useDesktopLyricsLoader({
  parser: useLyricsParser(),
  activeTrack,
  lyricContent,
  lyricFormat,
});

const { currentLyric, currentTitle } = useDesktopLyricsCurrentLine({
  activeTrack,
  currentTime,
  isLoading,
  lyricLines,
});

const { clearScheduledPositionSave, saveCurrentWindowPosition, scheduleSaveWindowPosition } = useDesktopLyricsWindowPosition();

async function startDrag(event: PointerEvent) {
  if (!hostClient.capabilities.nativeWindows || isLocked.value || event.button !== 0) return;
  isShellHovered.value = true;
  isDragging.value = true;
  try {
    // Paint the background before native window movement takes over input.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    if (disposed) return;
    await currentWindow.startDragging();
  } catch (error) {
    isDragging.value = false;
    throw error;
  }
}

function finishDrag() { isDragging.value = false; }
function enterShell() {
  finishDrag();
  isShellHovered.value = true;
}
function leaveShell() {
  if (isDragging.value) return;
  isShellHovered.value = false;
}

async function closeWindow() {
  if (!hostClient.capabilities.nativeWindows) return;
  await saveCurrentWindowPosition();
  await ctx.remote['mono.desktop-access'].closeWindow({});
}

function toggleLocked() {
  finishDrag();
  void saveDesktopAppearance(ctx, { ...appearance.value, locked: !isLocked.value });
}

function selectStyle(style: string) {
  void saveDesktopAppearance(ctx, { ...appearance.value, style });
}

async function runAction(action: DesktopLyricsAction) {
  if (action === 'close') {
    await closeWindow();
    return;
  }

  const service=controls.value;if(!service)throw new Error('Desktop controls are unavailable');
  await service.send(action);
}

onMounted(async () => {
  window.addEventListener('pointerup', finishDrag);
  document.body.classList.add('desktop-lyrics-page');
  const reader=presentation.value;
  if(reader)unlistenLyricsUpdate=startDesktopPresentationReader(reader,applyDesktopLyricsState);
  if (hostClient.capabilities.nativeWindows) {
    hoverTimer = setInterval(() => { void refreshPointerPresence(); }, 150);
    const stopMoved = await currentWindow.onMoved(() => {
      if (!disposed) {
        scheduleSaveWindowPosition();
      }
    });
    if (disposed) { stopMoved(); return; }
    unlistenWindowMoved = stopMoved;
    await controls.value?.send('ready');
  }
});

onBeforeUnmount(() => {
  disposed = true;
  if (hoverTimer !== undefined) clearInterval(hoverTimer);
  window.removeEventListener('pointerup', finishDrag);
  document.body.classList.remove('desktop-lyrics-page');
  stopLyricsLoading();
  clearScheduledPositionSave();
  unlistenLyricsUpdate?.();
  unlistenLyricsUpdate = null;
  unlistenWindowMoved?.();
  unlistenWindowMoved = null;
  void saveCurrentWindowPosition().catch(() => {});
});
</script>

<template>
  <main
    class="desktop-lyrics-shell"
    :class="{ 'is-playing': isPlaying, 'is-locked': isLocked, 'is-dragging': isDragging, 'is-hovered': isShellHovered, 'is-card': selectedStyle.value !== 'floating' }"
    :style="{ ...appearanceStyle, '--desktop-lyric-color': lyricColor, '--desktop-lyric-glow-color': lyricGlowColor }"
    @mouseenter="enterShell"
    @mouseleave="leaveShell"
    @dblclick="closeWindow"
  >
    <DesktopLyricsControls
      v-if="selectedStyle.value === 'floating'"
      @pointerdown="startDrag"
      :current-title="currentTitle"
      :is-locked="isLocked"
      :is-playing="isPlaying"
      :is-shell-hovered="isShellHovered || isDragging"
      @close="runAction('close')"
      @next="runAction('next')"
      @previous="runAction('previous')"
      @toggle-locked="toggleLocked"
      @toggle-play="runAction('toggle-play')"
    />
    <DesktopLyricsText v-if="selectedStyle.value === 'floating'" :lyric="currentLyric" />
    <component :is="selectedStyle.component" v-else :key="selectedStyle.value + String(selectedStyle.bindings?.expectedRevision ?? '')" v-bind="selectedStyle.bindings" :locked="isLocked" @failed="selectStyle('floating')" :style-id="selectedStyle.value" :track="activeTrack" :lines="lyricLines" :current-time="currentTime" :is-playing="isPlaying" @action="runAction" @drag="startDrag" @style="selectStyle" />
  </main>
</template>

<style scoped>
.desktop-lyrics-shell {
  display: grid;
  grid-template-rows: 34px minmax(0, 1fr);
  width: 100vw;
  height: 100vh;
  align-items: center;
  justify-items: center;
  padding: 8px 28px 12px;
  color: var(--desktop-lyric-color, #ff2c69);
  background: transparent;
  border-radius: 10px;
  transition: background 140ms ease, box-shadow 140ms ease;
  user-select: none;
}

.desktop-lyrics-shell:hover,
.desktop-lyrics-shell.is-hovered,
.desktop-lyrics-shell.is-dragging {
  background: rgba(210, 210, 210, 0.46);
  box-shadow:
    inset 0 0 0 1px rgba(160, 160, 160, 0.3),
    0 8px 28px rgba(0, 0, 0, 0.08);
}

.desktop-lyrics-shell:not(.is-locked) :deep(.desktop-lyrics-controls) {
  cursor: grab;
}

.desktop-lyrics-shell.is-dragging:not(.is-locked) :deep(.desktop-lyrics-controls) {
  cursor: grabbing;
}

.desktop-lyrics-shell.is-card {
  display: block;
  padding: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

</style>
