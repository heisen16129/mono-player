<script setup lang="ts">
import { nextTick, onMounted, onScopeDispose, provide, shallowRef, type Component } from 'vue';
import { currentWindow } from '../../../platform/window';
import type { WindowUnlisten } from '../../../platform/window';
import type { LyricsParser } from '../../../../packages/plugin-contracts/src/lyrics';
import type {DesktopLyricsWindow} from '../../../../packages/plugin-contracts/src/desktop-window';
import type {DesktopPresentationReader} from '../../../../packages/plugin-contracts/src/desktop-presentation';
import type {DesktopPlaybackControls} from '../../../../packages/plugin-contracts/src/desktop-actions';
import { DESKTOP_PRESENTATION,DESKTOP_CONTROLS,DESKTOP_WINDOW,LYRICS_PARSER } from '../../ui/context';
import { createDesktopSession } from '../session';
import { builtinPluginHost, bootstrapDesktop } from '../../loader/builtinHost';

const component = shallowRef<Component>();
const parser = shallowRef<LyricsParser>();
const desktopWindow=shallowRef<DesktopLyricsWindow>();
const controls=shallowRef<DesktopPlaybackControls>();
const presentation=shallowRef<DesktopPresentationReader>();
provide(DESKTOP_PRESENTATION,presentation);
provide(DESKTOP_CONTROLS,controls);
provide(DESKTOP_WINDOW,desktopWindow);
const failed = shallowRef(false);
const failureMessage = shallowRef('');
const closing = shallowRef(false);
let disposed = false;
let unlistenClose: WindowUnlisten | undefined;
provide(LYRICS_PARSER, parser);

function formatFailure(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const detail = error as { code?: unknown; message?: unknown };
    if (typeof detail.message === 'string') {
      return typeof detail.code === 'string' ? `${detail.code}: ${detail.message}` : detail.message;
    }
    try { return JSON.stringify(error); }
    catch { return '未知错误'; }
  }
  return String(error);
}

const session = createDesktopSession({...builtinPluginHost, bootstrapDesktop});
void session.ready.then(surface => {
  if (disposed || closing.value) return;
  parser.value = surface?.parser;
  desktopWindow.value=surface?.window;
  controls.value=surface?.controls;
  presentation.value=surface?.presentation;
  component.value = surface?.component;
  if (!surface) failed.value = true;
}, error => {
  console.error('Desktop lyrics session failed to start', error);
  if (!disposed) {
    failureMessage.value = formatFailure(error);
    failed.value = true;
  }
  void session.dispose().catch(() => console.warn('Desktop lyrics cleanup failed'));
});

async function close() {
  if (closing.value) return;
  closing.value = true;
  component.value = undefined;
  parser.value = undefined;
  desktopWindow.value=undefined;
  controls.value=undefined;
  presentation.value=undefined;
  await nextTick();
  try { await session.dispose(); }
  catch { console.warn('Desktop lyrics cleanup requires window destruction'); }
  unlistenClose?.();
  unlistenClose = undefined;
  await currentWindow.close();
}
onMounted(() => {
  void currentWindow.onCloseRequested(async event => {
    event.preventDefault();
    await close();
  }).then(stop => {
    if (disposed) stop();
    else unlistenClose = stop;
  }).catch(() => {
    if (!disposed) console.warn('Desktop lyrics close listener is unavailable');
  });
});
onScopeDispose(() => {
  disposed = true;
  component.value = undefined;
  parser.value = undefined;
  desktopWindow.value=undefined;
  controls.value=undefined;
  presentation.value=undefined;
  unlistenClose?.();
  void session.dispose().catch(() => console.warn('Desktop lyrics cleanup failed'));
});
</script>

<template>
  <component :is="component" v-if="component" />
  <main v-else-if="failed && !closing" class="desktop-lyrics-placeholder" role="status">
    <span>桌面歌词暂不可用</span>
    <code>{{ failureMessage }}</code>
    <button type="button" @click="close">关闭</button>
  </main>
</template>

<style scoped>
.desktop-lyrics-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  height: 100vh;
  color: var(--smw-text-body, #eee);
}
.desktop-lyrics-placeholder code {
  max-width: min(70vw, 720px);
  overflow-wrap: anywhere;
  color: var(--smw-text-secondary, #aaa);
  font-size: 12px;
}
</style>
