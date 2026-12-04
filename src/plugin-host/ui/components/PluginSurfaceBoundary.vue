<script setup lang="ts">
import { onErrorCaptured, ref, watch } from 'vue';
import { useWindowDrag } from '../../../composables/useWindowDrag';

const props = withDefaults(defineProps<{ resetKey?: unknown; available?: boolean }>(), { available: true });
const failed = ref(false);
const { startWindowDrag } = useWindowDrag();
watch(() => props.resetKey, () => { failed.value = false; });
onErrorCaptured((error, _instance, info) => {
  console.error('UI surface failed', info, error);
  failed.value = true;
  return false;
});
</script>

<template>
  <slot v-if="!failed && available !== false" />
  <slot v-else name="fallback">
    <section class="plugin-surface-recovery" role="alert">
      <div class="recovery-window-drag" aria-hidden="true" @mousedown="startWindowDrag" />
      <p>此页面暂时无法显示。</p>
      <button v-if="available !== false" type="button" @click="failed = false">重新显示</button>
    </section>
  </slot>
</template>

<style scoped>
.plugin-surface-recovery {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
  height: 100%;
  min-height: 120px;
  color: var(--text-primary);
  font: var(--smw-font-body, 400 14px/20px system-ui, sans-serif);
}
.recovery-window-drag {
  position: fixed;
  top: 0;
  left: 0;
  right: 112px;
  height: 40px;
  z-index: 23;
}
.plugin-surface-recovery button { padding: 8px 16px; font: var(--smw-font-control, 600 13px/18px system-ui, sans-serif); cursor: pointer; }
</style>
