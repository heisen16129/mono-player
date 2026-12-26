<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue';
import { onMounted, ref } from 'vue';

defineProps<{ label: string }>();
const emit = defineEmits<{ back: [] }>();
const button = ref<HTMLButtonElement>();
onMounted(() => button.value?.focus({ preventScroll: true }));
</script>

<template>
  <div class="plugin-back-bar">
    <button ref="button" type="button" @click="emit('back')">
      <ArrowLeft :size="17" aria-hidden="true" />{{ label }}
    </button>
  </div>
</template>

<style scoped>
.plugin-back-bar { flex: none; display: flex; align-items: center; }
button {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 10px; border: 0;
  border-radius: 6px; color: var(--smw-text-primary); background: transparent;
  font: var(--smw-font-control); cursor: pointer;
}
button:hover { background: var(--smw-bg-selected); }
button:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
</style>
