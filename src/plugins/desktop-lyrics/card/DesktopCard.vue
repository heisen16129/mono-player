<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import type { Track, LyricLine } from '../../../types/music';
// @ts-expect-error The bundled card renderer is shipped as JavaScript.
import renderer from '../../../../plugin/playback-card/ui/renderer.mjs';

const props = defineProps<{ styleId: string; track: Track | null; lines: LyricLine[]; currentTime: number; isPlaying: boolean }>();
const emit = defineEmits<{ action: [action: 'previous' | 'next' | 'toggle-play' | 'close' | { type: 'seek'; time: number }]; drag: [event: PointerEvent]; style: [value: string] }>();
const host = ref<HTMLElement>();
let mounted = false;
function update() {
  if (!mounted) return;
  const trackKey = props.track?.path ?? '';
  renderer.update({ type: 'config', config: { desktop: true, cardStyle: props.styleId } });
  renderer.update({ type: 'track', trackKey, activeTrack: props.track });
  renderer.update({ type: 'lyrics', trackKey, lines: props.lines });
  renderer.update({ type: 'playback', playback: { currentTime: props.currentTime, isPlaying: props.isPlaying } });
}
onMounted(() => {
  const root = host.value!.attachShadow({ mode: 'open' });
  renderer.mount(root, {
    player: { previous: () => emit('action', 'previous'), next: () => emit('action', 'next'), pause: () => emit('action', 'toggle-play'), play: () => emit('action', 'toggle-play'), seek: (time: number) => emit('action', { type: 'seek', time }) },
    ui: { close: () => emit('action', 'close'), openPage: () => {} },
    config: { set: (config: { cardStyle: string }) => emit('style', config.cardStyle) },
    window: { startDragging: () => emit('drag', new PointerEvent('pointerdown', { button: 0 })) },
  });
  mounted = true;
  update();
});
watch(() => [props.styleId, props.track, props.lines, props.currentTime, props.isPlaying], update);
onBeforeUnmount(() => { mounted = false; renderer.destroy(); });
</script>

<template><div ref="host" class="desktop-card" /></template>

<style scoped>
.desktop-card { width: 100%; height: 100%; min-height: 0; }
</style>
