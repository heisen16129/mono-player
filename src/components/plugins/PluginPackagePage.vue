<script setup lang="ts">
import type { ScopedFrontendServices } from '../../plugin-host/pages/frontendServices';
import { onScopeDispose, ref } from 'vue';
import type { TrackPageBinder } from '../../plugin-host/pages/trackPage';
import PluginPackageFrame from './PluginPackageFrame.vue';
import type { LyricsBackgroundSnapshot } from '../../plugin-host/pages/lyricsSnapshot';
import type { LyricsVariant } from '../../../packages/plugin-contracts/src/lyrics';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

// Switching packages must remount this wrapper and its authorization scope.
const props = defineProps<{ pluginId: string; autoSize?: boolean; bindPage?: TrackPageBinder; pageService?: ScopedFrontendServices; nativeAnchorUpdates?: boolean; watchTrackPage?: (changed: () => void) => () => void; hideLoading?: boolean; requirePresentation?: boolean; recoverImmediately?: boolean; loadTimeoutMs?: number; preview?: boolean; settings?: boolean; expectedRevision?: string; readLyrics?: (canReadCover:boolean) => LyricsStyleSnapshot; resolveLyrics?: (source:string) => Promise<LyricsVariant | null>; readBackground?: (canReadCover:boolean) => LyricsBackgroundSnapshot }>();
const emit = defineEmits<{ ready: []; unready: []; failed: [cause: unknown] }>();
const height = ref(640);
const frame = ref<InstanceType<typeof PluginPackageFrame>>();
const attempt = ref(0);
const failed = ref(false);
const retryable = ref(false);
const retrying = ref(false);
const closed = ref(false);
let disposed = false;
function failure(owner: number, canRetry: boolean, cause: unknown) {
  if (disposed || closed.value || owner !== attempt.value) return;
  failed.value = true;
  retryable.value = canRetry;
  emit('failed', cause);
}
async function close(keepPreview = false) {
  closed.value = true;
  retryable.value = false;
  await frame.value?.close(keepPreview);
}
async function retry() {
  if (disposed || closed.value || retrying.value || !retryable.value) return;
  retrying.value = true;
  retryable.value = false;
  try {
    await frame.value?.close();
    if (disposed || closed.value) return;
    failed.value = false;
    attempt.value++;
  } finally { retrying.value = false; }
}
onScopeDispose(() => { disposed = true; });
defineExpose({ close });
</script>

<template>
  <div class="package-page-shell" :style="autoSize ? { height: `${height}px`, flex: 'none' } : undefined">
    <PluginPackageFrame ref="frame" :key="attempt" v-bind="props" :attempt="attempt" class="package-frame" @ready="emit('ready')" @unready="emit('unready')" @failed="failure" @resize="height = $event" />
    <button v-if="failed && !closed" type="button" :disabled="!retryable || retrying" @click="retry">重新加载页面</button>
  </div>
</template>

<style scoped>
.package-page-shell { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; }
.package-frame { flex: 1; min-height: 0; }
button { align-self: flex-start; margin: 0 24px 24px; padding: 6px 12px; border: 1px solid var(--border-color, #8884); border-radius: 6px; background: transparent; color: inherit; font: var(--smw-font-control); cursor: pointer; }
button:disabled { opacity: .45; cursor: default; }
</style>
