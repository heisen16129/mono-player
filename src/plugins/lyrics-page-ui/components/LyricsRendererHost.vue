<script setup lang="ts">
import { onErrorCaptured, onMounted, ref, watch } from 'vue';
import { registerClientUpdateSurface } from '../../../plugin-host/loader/clientUpdateHandoffs';
import { lyricsRendererOwner } from '../../lyrics-renderers/registry';
import LyricsRendererSurface from '../../lyrics-renderers/components/LyricsRendererSurface.vue';
import type { LyricsRendererContext, LyricsRendererPlugin } from '../../lyrics-renderers/types/lyricsRenderer';

const props = defineProps<{
  context: LyricsRendererContext;
  plugin: LyricsRendererPlugin;
  selectedRendererId?: string;
  isVisible?: boolean;
}>();

const emit = defineEmits<{
  error: [error: unknown, pluginId: string];
}>();

const hasError = ref(false);
const updatingStyle = ref<string>();
const isVisible = () => props.isVisible ?? props.context.isOpen;
const selectedId = () => props.selectedRendererId ?? props.plugin.id;
onMounted(() => {
  watch([isVisible, selectedId], ([visible, id], _, cleanup) => {
    if (!visible) return;
    cleanup(registerClientUpdateSurface({
      owner: () => !hasError.value && props.plugin.id === id ? lyricsRendererOwner(props.plugin) : undefined,
      capture() {
        updatingStyle.value = id;
        return () => { if (updatingStyle.value === id) updatingStyle.value = undefined; };
      },
    }));
  }, { immediate: true, flush: 'sync' });
});

watch(
  () => props.plugin.id,
  () => {
    hasError.value = false;
  },
);

onErrorCaptured((error) => {
  console.error('Lyrics renderer failed', props.plugin.id, error);
  hasError.value = true;
  emit('error', error, props.plugin.id);
  return false;
});

</script>

<template>
  <div class="lyrics-renderer-host">
    <div v-if="updatingStyle" class="lyrics-update-status" role="status">正在更新歌词样式…</div>
    <LyricsRendererSurface v-else-if="!hasError && plugin.hostSurface" :context="context" :edge-to-edge="plugin.ownsSurface && plugin.hostSurface !== 'inset'" :reserve-player-bar="plugin.hostSurface === 'inset'">
      <component :is="plugin.component" :key="plugin.id" class="lyrics-renderer-layer" :context="context" />
    </LyricsRendererSurface>
    <component
      :is="plugin.component"
      v-else-if="!hasError"
      :key="plugin.id"
      class="lyrics-renderer-layer"
      :context="context"
    />
  </div>
</template>

<style scoped>
.lyrics-renderer-host {
  display: contents;
}

.lyrics-update-status {
  display: grid;
  place-items: center;
  min-height: 100%;
  font-size: .875rem;
  opacity: .75;
}

.lyrics-renderer-layer {
  position: relative;
  z-index: 1;
}
</style>
