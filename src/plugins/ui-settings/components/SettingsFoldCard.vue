<script setup lang="ts">
import { ref } from 'vue';

const props = withDefaults(defineProps<{ title: string; initiallyOpen?: boolean; enabled?: boolean }>(), { enabled: true });
const activated = ref(props.initiallyOpen === true);
function activate(event: Event) {
  if ((event.currentTarget as HTMLDetailsElement).open) activated.value = true;
}
</script>

<template>
  <details v-if="enabled !== false" class="native-settings-fold" :open="initiallyOpen" @toggle="activate">
    <summary>{{ title }}</summary>
    <div v-if="activated" class="native-settings-fold-body"><slot /></div>
  </details>
  <slot v-else />
</template>

<style scoped>
.native-settings-fold { min-width: 0; border-radius: var(--smw-overlay-radius, 10px); border: 1px solid var(--smw-border); background: var(--smw-bg-panel); }
.native-settings-fold-body { min-width: 0; }
</style>
