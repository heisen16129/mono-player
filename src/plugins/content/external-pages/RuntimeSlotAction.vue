<script setup lang="ts">
import { ref } from 'vue';
import { AudioLines, Plug, Speaker } from '@lucide/vue';
const props = defineProps<{
  label: string; icon?: string; invoke(): Promise<void>;
}>();
const pending = ref(false);
async function click() {
  if (pending.value) return;
  pending.value = true;
  try { await props.invoke(); }
  catch (error) { console.warn('Plugin action failed', error); }
  finally { pending.value = false; }
}
</script>

<template>
  <button class="icon-button" type="button" :title="label" :aria-label="label"
    :disabled="pending" @click="click">
    <component v-if="icon" :is="icon === 'speaker' ? Speaker : icon === 'audio-lines' ? AudioLines : Plug" :size="18" aria-hidden="true" />
    <span v-else>{{ label }}</span>
  </button>
</template>
