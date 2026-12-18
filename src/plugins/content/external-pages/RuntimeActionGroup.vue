<script setup lang="ts">
import { ref } from 'vue';
import type { BoundAction } from './runtimeActions';

const props = defineProps<{
  actions: readonly BoundAction[];
  revision?: string;
  disabled?: boolean;
  runAction?: (invoke: () => Promise<void>) => Promise<void>;
}>();
const pending = ref<string>();
async function click(action: BoundAction) {
  if (props.disabled || pending.value) return;
  pending.value = action.id;
  try {
    if (props.runAction) await props.runAction(action.invoke);
    else await action.invoke();
  } catch (error) { console.warn('Plugin action failed', error); }
  finally { pending.value = undefined; }
}
</script>

<template>
  <template v-for="action in actions" :key="action.id">
    <button v-if="!revision || action.revision === revision" type="button" :disabled="disabled || Boolean(pending)"
      @click="click(action)">{{ action.label }}</button>
  </template>
</template>
