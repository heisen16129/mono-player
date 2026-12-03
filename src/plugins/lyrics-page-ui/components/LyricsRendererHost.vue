<script setup lang="ts">
import { onErrorCaptured, ref, watch } from 'vue';
import type { LyricsRendererContext, LyricsRendererPlugin } from '../../lyrics-renderers/types/lyricsRenderer';

const props = defineProps<{
  context: LyricsRendererContext;
  plugin: LyricsRendererPlugin;
}>();

const emit = defineEmits<{
  error: [error: unknown, pluginId: string];
}>();

const hasError = ref(false);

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
    <component
      :is="plugin.component"
      v-if="!hasError"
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

.lyrics-renderer-layer {
  position: relative;
  z-index: 1;
}
</style>
