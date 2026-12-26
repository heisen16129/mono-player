<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { usePluginContext } from '../../remote-client/vue';

const emit = defineEmits<{ close: [] }>();
const BaseDialog = usePluginContext()['mono.base.dialog'].component;
const dialog = ref<InstanceType<typeof BaseDialog>>();
onMounted(() => dialog.value?.$el.querySelector('header button')?.focus());

function handleEscape(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  event.stopPropagation();
  emit('close');
}
</script>

<template>
  <BaseDialog ref="dialog" class="use-app-theme" title="插件页面" label="插件页面" close-label="关闭插件页面"
    :z-index="120" width="min(1060px, calc(100vw - 48px))" max-height="calc(100dvh - 48px)" overflow="hidden"
    grid-template-rows="auto minmax(0, 1fr)" @close="emit('close')" @keydown.esc="handleEscape">
    <div class="plugin-page-dialog-body"><slot /></div>
  </BaseDialog>
</template>

<style scoped>
.plugin-page-dialog-body {
  height: min(660px, calc(100dvh - 112px));
  min-height: 0;
  overflow: hidden;
}
</style>
