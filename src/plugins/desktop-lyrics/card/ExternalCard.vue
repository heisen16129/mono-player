<script setup lang="ts">
import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
const ctx = usePluginContext();
import type { Track, LyricLine } from '../../../types/music';
import type { DesktopCardAction, DesktopCardSnapshot } from '../../../../packages/plugin-contracts/src/desktop-card';
import type { createPageSession, PageActivation } from '../../../plugin-host/pages/session';
import { connectPackagePage } from '../../../plugin-host/transport/packageConnection';
import { useArtworkResource } from '../../../composables/useArtworkResource';

const props = defineProps<{ createSession: (pluginId: string) => ReturnType<typeof createPageSession>; pluginId: string; expectedRevision: string; canControl: boolean; canReadArtwork: boolean; styleId: string; locked: boolean; track: Track | null; lines: LyricLine[]; currentTime: number; isPlaying: boolean }>();
const emit = defineEmits<{ action: [action: Exclude<DesktopCardAction, 'drag'>]; drag: [event: PointerEvent]; failed: [] }>();
const frame = ref<HTMLIFrameElement>();
const activation = shallowRef<PageActivation>();
const error = ref('');
const artwork = ref<string | null>(null);
const resource = useArtworkResource(() => props.track?.associatedArtwork || props.track?.artwork, () => props.track?.coverVersion, () => props.track?.id, () => props.canReadArtwork);
watch(resource.url, (url, _, cleanup) => {
  artwork.value = null;
  if (!url) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  void fetch(url, { signal: controller.signal }).then(async response => {
    if (!response.ok) throw new Error('Artwork unavailable');
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size > 4 * 1024 * 1024) return;
    const bitmap = await createImageBitmap(blob);
    let result = '';
    try {
      const canvas = document.createElement('canvas');canvas.width=128;canvas.height=128;
      const context = canvas.getContext('2d');if (!context) return;
      context.drawImage(bitmap,0,0,128,128);result=canvas.toDataURL('image/jpeg',0.65);
    } finally { bitmap.close(); }
    if (result.length > 24 * 1024) return;
    if (!controller.signal.aborted) artwork.value = result;
  }).catch(() => {});
}, { immediate: true });
const session = props.createSession(props.pluginId);
let disconnect: (() => void) | undefined;
let closed = false;
async function close() { if (closed) return; closed = true; disconnect?.(); activation.value = undefined; await session.close(); }
async function fail() { if (closed) return; error.value = '卡片加载失败，已回退悬浮歌词。'; await close().catch(() => {}); emit('failed'); }
function snapshot(): DesktopCardSnapshot {
  const track = props.track;
  return { styleId: props.styleId, track: track ? { id: track.id, title: track.title, artist: track.artist, album: track.album, duration: track.duration, artwork: props.canReadArtwork ? artwork.value : null } : null,
    lines: props.lines.map(line => ({ time: line.time, text: line.text })), currentTime: props.currentTime, isPlaying: props.isPlaying, locked: props.locked };
}
async function loaded() {
  const current = activation.value;
  if (!current || !frame.value || closed || disconnect) return;
  try {
    disconnect = connectPackagePage(frame.value, current.frameUrl, session, () => { void fail(); });
    await session.ready();
  } catch { await fail(); }
}
let publishTimer: ReturnType<typeof setTimeout> | undefined;
let publishing = false;
async function publish() {
  const current = activation.value;
  if (closed || !current || publishing) return;
  publishing = true;
  try {
    await ctx.remote['mono.desktop-card'].publish({ pluginId: current.pluginId, instanceId: current.instanceId, snapshot: snapshot() });
  } catch { if (!closed) await fail(); }
  finally {
    publishing = false;
    if (!closed) publishTimer = setTimeout(() => { void publish(); }, 150);
  }
}
onMounted(async () => {
  try {
    const current = await session.start();
    if (closed || !current) return;
    if (current.packageRevision !== props.expectedRevision) throw new Error('Card package changed');
    await ctx.remote['mono.desktop-card'].publish({ pluginId: current.pluginId, instanceId: current.instanceId, snapshot: snapshot() });
    if (closed) return;
    activation.value = current;
    void publish();
  } catch { await fail(); }
});
onScopeDispose(() => { clearTimeout(publishTimer); void close().catch(() => console.warn('Desktop card cleanup failed')); });
</script>

<template>
  <section class="external-card">
    <p v-if="error" role="alert">{{ error }}</p>
    <iframe v-else-if="activation" ref="frame" :src="activation.frameUrl" :title="activation.title" sandbox="allow-scripts" referrerpolicy="no-referrer" @load="loaded" @error="fail" />
    <p v-else role="status">正在加载卡片…</p>
  </section>
</template>

<style scoped>
.external-card { width: 100%; height: 100%; min-height: 0; }
iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; }
</style>
