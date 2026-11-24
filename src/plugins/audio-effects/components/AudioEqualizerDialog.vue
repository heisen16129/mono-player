<script setup lang="ts">
import AudioEqualizer from './AudioEqualizer.vue';
import { useBaseDialog } from '../../base-dialog/vue';
const BaseDialog = useBaseDialog();
defineEmits<{ close: []; modeChange: [name: string] }>();
</script>

<template>
  <Teleport to="body">
  <BaseDialog label="音频效果器" close-label="关闭" panel-class="audio-effects-dialog" width="min(882px, calc(100vw - 32px))" max-height="calc(100vh - 48px)" overflow="auto" :z-index="160" close-on-overlay overlay-background="rgba(0,0,0,.45)" @close="$emit('close')">
    <AudioEqualizer @close="$emit('close')" @mode-change="$emit('modeChange', $event)" />
  </BaseDialog>
  </Teleport>
</template>

<style scoped>
:deep(.base-dialog-head) { display: none; }
:deep(.audio-effects-dialog) { background: transparent; border: 0; border-radius: 18px; }
:deep(.base-dialog-overlay) { inset: 0; padding: 16px; }
</style>
