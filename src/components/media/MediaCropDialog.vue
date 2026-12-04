<script setup lang="ts">
import { useBaseDialog } from '../../plugins/base-dialog/vue';
import { settingsText } from '../../plugins/ui-language/settingsText';

const BaseDialog = useBaseDialog();
withDefaults(defineProps<{ title: string; zIndex: number; busy?: boolean }>(), { busy: false });
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <Teleport to="body">
    <BaseDialog
      class="use-app-theme settings-typography"
      :title="title"
      :label="title"
      :close-label="settingsText('close')"
      :close-disabled="busy"
      :close-on-overlay="!busy"
      :z-index="zIndex"
      panel-class="crop-modal"
      width="min(578px, calc(100vw - 48px))"
      max-height="calc(100vh - var(--player-height) - 48px)"
      grid-template-rows="auto minmax(0, 1fr)"
      overflow="hidden"
      @close="!busy && emit('close')"
    >
      <div class="crop-content">
        <slot />
        <footer class="crop-actions"><slot name="actions" /></footer>
        <slot name="status" />
      </div>
    </BaseDialog>
  </Teleport>
</template>

<style scoped>
.crop-content { min-width: 0; min-height: 0; padding: 28px; overflow: auto; color: var(--smw-text-body); }
.crop-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 24px; }
.crop-actions :slotted(button) { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 36px; padding: 0 12px; border: 1px solid var(--smw-border); border-radius: 8px; color: var(--smw-text-body); background: var(--smw-bg-input); font: var(--smw-font-dialog-action); cursor: pointer; }
.crop-actions :slotted(button:hover:not(:disabled):not(.primary)) { background: var(--smw-bg-hover); }
.crop-actions :slotted(button.primary) { border-color: var(--smw-button-primary); color: var(--smw-button-primary-text, #fff); background: var(--smw-button-primary); }
.crop-actions :slotted(button.primary:hover:not(:disabled)) { filter: brightness(.96); }
.crop-actions :slotted(button:disabled) { opacity: .45; cursor: default; }
@media (max-width: 680px) {
  .crop-content { padding: 24px; }
}
</style>
