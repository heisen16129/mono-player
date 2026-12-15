<script setup lang="ts">
import type { TrackPageBinder } from '../../plugin-host/pages/trackPage';
import { usePluginContext } from '../../plugins/remote-client/vue';
const pluginPageHost = createPluginPageHost(usePluginContext());
import { inject, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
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
import { bindPagePresentation } from '../../plugin-host/pages/presentation';
import { bindPageTheme } from '../../plugin-host/pages/theme';
import { createLyricsPageSession } from '../../plugin-host/pages/lyricsSession';
import { backgroundSnapshotKey, createBackgroundCoverReader } from '../../plugin-host/pages/backgroundCover';

// One frame owns one authorization; the wrapper remounts it only after cleanup.
const props = defineProps<{pluginId:string;autoSize?:boolean;bindPage?:TrackPageBinder;watchTrackPage?:(changed:()=>void)=>()=>void;hideLoading?: boolean; preview?: boolean;settings?:boolean; expectedRevision?:string;attempt:number;readLyrics?:(canReadCover:boolean)=>LyricsStyleSnapshot;resolveLyrics?:(source:string)=>Promise<LyricsVariant|null>;readBackground?:(canReadCover:boolean)=>LyricsBackgroundSnapshot}>();
const emit = defineEmits<{ resize: [height:number]; failed: [attempt: number, retryable: boolean, cause: unknown] }>();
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
let failing = false;
function disconnectFrame() {
  const release = disconnect;
  disconnect = undefined;
  activation.value = undefined;
  release?.();
}
async function close() {
  closing.value = true;
  disconnectFrame();
  await session.close();
}
const fail = async (cause: unknown) => {
  if (closing.value || failing) return;
  failing = true;
  error.value = retryAllowed ? '插件页面无法加载，可以重试。' : '插件版本已变更，请刷新插件列表。';
  try {
    await close();
  } catch (cleanupError) {
    retryAllowed = false;
    error.value = '插件页面关闭失败，请重启应用。';
    console.warn('Plugin page cleanup failed', cleanupError);
  }
  emit('failed', props.attempt, retryAllowed, cause);
};
onMounted(async () => {
  try {
    const current = await session.start();
    if (!session.isCurrent()) return;
    if (current && props.expectedRevision && current.packageRevision !== props.expectedRevision) {
      retryAllowed = false;
      throw new Error('Plugin package changed');
    }
    activation.value = current;
  } catch (cause) { await fail(cause); }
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
    const presentation = bindPagePresentation(dispatch, props.autoSize ? height => emit('resize', height) : undefined);
    const theme = bindPageTheme(frame.value, presentation);
    disconnect = connectPackagePage(frame.value, activation.value.frameUrl, { ...connection, ...theme, watchTrackPage: props.watchTrackPage }, () => {
      if (session.isCurrent()) void fail(new Error('Plugin page connection closed'));
    });
    await session.ready();
  } catch (cause) { await fail(cause); }
}
onScopeDispose(() => {
  void close().catch(() => console.warn('Plugin page cleanup failed'));
});
defineExpose({close});
</script>

<template>
  <div class="plugin-package-page">
    <p v-if="error" role="alert">{{ error }}</p>
    <iframe v-else-if="activation" ref="frame" :src="activation.frameUrl"
      :title="activation.title" sandbox="allow-scripts" referrerpolicy="no-referrer" @load="loaded" @error="fail(new Error('Plugin iframe failed to load'))" />
    <p v-else-if="!closing && !hideLoading" role="status">正在加载插件…</p>
  </div>
</template>

<style scoped>
.plugin-package-page { width: 100%; height: 100%; min-height: 0; }
iframe { width: 100%; height: 100%; border: 0; }
p { padding: 24px; }
</style>
