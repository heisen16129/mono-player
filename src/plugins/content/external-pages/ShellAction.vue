<script setup lang="ts">
const props = defineProps<{
  useAsInterface: (prepare?: () => Promise<void>) => void;
  prepare?: () => Promise<void>;
  disabled?: boolean;
  reason?: string;
  report?: (error: unknown) => void;
}>();
function switchInterface() {
  if (props.disabled) return;
  try { props.useAsInterface(props.prepare); }
  catch (error) { props.report?.(error); }
}
</script>

<template>
  <button type="button" :disabled="disabled" :title="reason" @click.stop="switchInterface">使用此插件替换整套界面</button>
</template>
