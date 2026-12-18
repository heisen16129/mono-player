<script setup lang="ts">
import type { ScopedFrontendServices } from '../../plugin-host/pages/frontendServices';
import type { TrackPageBinder } from '../../plugin-host/pages/trackPage';
import { usePluginContext } from '../../plugins/remote-client/vue';
import { computed, inject, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { createPageSession, type PageActivation } from '../../plugin-host/pages/session';
import { connectPackagePage } from '../../plugin-host/transport/packageConnection';
import { createPluginPageHost } from '../../plugin-host/pages/host';
import { startLyricsPreview, startLyricsSettings } from '../../plugins/lyrics-renderers/services/pages';
import { bindLyricsSnapshot } from '../../plugin-host/pages/lyricsSnapshot';
import { watchLyricsUpdates } from '../../plugin-host/pages/lyricsUpdates';
import { LYRICS_PARSER } from '../../plugin-host/ui/context';
import type { LyricsVariant } from '../../../packages/plugin-contracts/src/lyrics';
const parser = inject(LYRICS_PARSER, undefined);
import type { LyricsBackgroundSnapshot } from '../../plugin-host/pages/lyricsSnapshot';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';
import { bindPagePresentation, createFirstViewGate } from '../../plugin-host/pages/presentation';
import { bindPageTheme } from '../../plugin-host/pages/theme';
import { createLyricsPageSession } from '../../plugin-host/pages/lyricsSession';
import { backgroundSnapshotKey, createBackgroundCoverReader } from '../../plugin-host/pages/backgroundCover';
import { lyricsPageStartupReady } from '../../plugin-host/startup/state';

// One frame owns one authorization; the wrapper remounts it only after cleanup.
const props = defineProps<{pluginId:string;autoSize?:boolean;bindPage?:TrackPageBinder; pageService?: ScopedFrontendServices;nativeAnchorUpdates?:boolean;watchTrackPage?:(changed:()=>void)=>()=>void;hideLoading?: boolean; requirePresentation?: boolean; recoverImmediately?: boolean; loadTimeoutMs?: number; preview?: boolean;settings?:boolean; expectedRevision?:string;attempt:number;readLyrics?:(canReadCover:boolean)=>LyricsStyleSnapshot;resolveLyrics?:(source:string)=>Promise<LyricsVariant|null>;readBackground?:(canReadCover:boolean)=>LyricsBackgroundSnapshot}>();
const emit = defineEmits<{ ready: []; unready: []; resize: [height:number]; failed: [attempt: number, retryable: boolean, cause: unknown] }>();
const startupReady = inject(lyricsPageStartupReady, undefined);
const pluginPageHost = createPluginPageHost(usePluginContext(), props.pageService);
let retryAllowed = true;
const activation = shallowRef<PageActivation>();
const frame = ref<HTMLIFrameElement>();
const error = ref('');
const session = props.settings ? createLyricsPageSession(props.pluginId, { ...pluginPageHost, start: startLyricsSettings }, 'settings')
  : props.preview ? createLyricsPageSession(props.pluginId, { ...pluginPageHost, start: startLyricsPreview }, true)
  : props.readLyrics || props.readBackground
  ? createLyricsPageSession(props.pluginId, pluginPageHost)
  : createPageSession(props.pluginId, pluginPageHost);
let disconnect: (() => void) | undefined;
const closing = ref(false);
const presented = ref(false);
const waitingForPresentation = computed(() => props.requirePresentation === true && !presented.value);
const pending = computed(() => !error.value && !closing.value && (!activation.value || waitingForPresentation.value));
const showLoading = ref(false);
let loadingTimer: ReturnType<typeof setTimeout> | undefined;

let failing = false;
let startupTimer: ReturnType<typeof setTimeout> | undefined;
function stopStartupTimer() {
  clearTimeout(startupTimer);
  startupTimer = undefined;
  clearTimeout(loadingTimer);
  loadingTimer = undefined;
}
function disconnectFrame(keepPreview = false) {
  const release = disconnect;
  disconnect = undefined;
  if (!keepPreview) activation.value = undefined;
  release?.();
}
async function close(keepPreview = false) {

  if (!closing.value) emit('unready');
  closing.value = true;
  stopStartupTimer();
  // Revoke JS access promptly. During shell handoff leave the current pixels
  // in place until the native instance stops, instead of showing a blank page.
  const cleanup = session.close();
  try { disconnectFrame(keepPreview); }
  catch (error) { console.warn('Plugin transport cleanup failed', error); }
  await cleanup;
  activation.value = undefined;
}
const fail = async (cause: unknown) => {
  if (closing.value || failing) return;
  failing = true;
  stopStartupTimer();
  error.value = retryAllowed ? '插件页面无法加载，可以重试。' : '插件版本已变更，请刷新插件列表。';
  try {
    const cleanup = close();
    if (props.recoverImmediately) emit('failed', props.attempt, false, cause);
    await cleanup;
  } catch (cleanupError) {
    retryAllowed = false;
    error.value = '插件页面关闭失败，请重启应用。';
    console.warn('Plugin page cleanup failed', cleanupError);
  }
  if (!props.recoverImmediately) emit('failed', props.attempt, retryAllowed, cause);
};
async function start() {
  if (closing.value) return;
  if (!props.hideLoading) loadingTimer = setTimeout(() => { showLoading.value = true; }, 180);
  const timeout = props.loadTimeoutMs ?? (props.requirePresentation ? 15_000 : undefined);
  if (timeout) startupTimer = setTimeout(() => {
    void fail(new Error('插件页面未就绪'));
  }, timeout);
  try {
    const current = await session.start();
    if (!session.isCurrent()) return;
    if (current && props.expectedRevision && current.packageRevision !== props.expectedRevision) {
      retryAllowed = false;
      throw new Error('Plugin package changed');
    }
    activation.value = current;
  } catch (cause) { await fail(cause); }
}
onMounted(() => {
  const isLyricsPage = !props.preview && !props.settings && (props.readLyrics || props.readBackground);
  if (isLyricsPage && startupReady && !startupReady.value) {
    watch(startupReady, start, { once: true, flush: 'post' });
  } else {
    void start();
  }
});
const prepareBackgroundCover = createBackgroundCoverReader();
async function loaded() {
  if (!activation.value || !frame.value || !session.isCurrent() || disconnect) return;
  try {
    const readBackground = props.readBackground;
    const readLyrics = props.readLyrics;
    const read = readLyrics ?? (readBackground && (async (canReadCover: boolean) => {
      const snapshot = readBackground(canReadCover);
      const cover = canReadCover ? await prepareBackgroundCover(snapshot.cover) : null;
      return { ...snapshot, cover };
    }));
    const connection = read
      ? { ...session, lyricsSnapshots: true,
        ...(readLyrics ? { watchLyrics: (changed: () => void) => watchLyricsUpdates(readLyrics, changed) } : {}),
        ...(readLyrics && !props.preview && !readBackground ? {
          watchAppearance: (changed: () => void) => watch(() => JSON.stringify(readLyrics(false).typography), changed),
        } : {}),
        ...(readBackground && !readLyrics ? {
          watchBackground: (changed: () => void) => watch(() => backgroundSnapshotKey(readBackground(true)), changed),
        } : {}),
        dispatch: bindLyricsSnapshot(session.dispatch, read, Boolean(props.readBackground), props.resolveLyrics ? {
        parse: async input => await parser?.value?.parse(input) ?? null,
        resolve: props.resolveLyrics,
      } : undefined) }
      : session;
    const dispatch = props.bindPage?.(connection.dispatch, session.isCurrent) ?? connection.dispatch;
    const waits = props.requirePresentation === true;
    const gate = createFirstViewGate(() => session.isCurrent() && !closing.value, () => {
      presented.value = true;
      stopStartupTimer();
      emit('ready');
    });
    const presentation = bindPagePresentation(dispatch, props.autoSize ? height => emit('resize', height) : undefined,
      waits ? gate.presented : undefined);
    const theme = bindPageTheme(frame.value, presentation);
    disconnect = connectPackagePage(frame.value, activation.value.frameUrl, { ...connection, ...theme, nativeAnchorUpdates: props.nativeAnchorUpdates, watchTrackPage: props.watchTrackPage }, () => {
      if (session.isCurrent()) void fail(new Error('Plugin page connection closed'));
    });
    await session.ready();
    if (session.isCurrent() && !closing.value) {
      if (waits) gate.connected();
      else {
        stopStartupTimer();
        emit('ready');
      }
    }
  } catch (cause) { await fail(cause); }
}
onScopeDispose(() => {
  void close().catch(() => console.warn('Plugin page cleanup failed'));
});
defineExpose({ close });
</script>

<template>
  <div class="plugin-package-page" :aria-busy="pending || undefined">
    <p v-if="error" role="alert">{{ error }}</p>
    <iframe v-else-if="activation" ref="frame" :src="activation.frameUrl"
      :title="activation.title" :class="{ 'awaiting-first-view': waitingForPresentation }"
      :inert="closing || waitingForPresentation" sandbox="allow-scripts" referrerpolicy="no-referrer" @load="loaded" @error="fail(new Error('Plugin iframe failed to load'))" />
    <p v-if="pending && showLoading" class="package-loading" role="status">正在加载插件…</p>
  </div>
</template>

<style scoped>
.plugin-package-page { position: relative; width: 100%; height: 100%; min-height: 0; }
iframe { display: block; width: 100%; height: 100%; border: 0; }
.awaiting-first-view { visibility: hidden; pointer-events: none; }
.package-loading { position: absolute; inset: 0; margin: 0; pointer-events: none; color: var(--smw-text-secondary); }
p { padding: 24px; }
</style>
