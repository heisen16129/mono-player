<script setup lang="ts">
import { nextTick, onMounted, onBeforeUnmount, ref } from 'vue';
import { useBaseDialog } from '../../base-dialog/vue';
import { settingsText } from '../../ui-language/settingsText';
import KeyLauncherPreview from './KeyLauncherPreview.vue';
import ShortcutEnableSwitch from './ShortcutEnableSwitch.vue';

const emit = defineEmits<{ close: [] }>();
const BaseDialog = useBaseDialog();
const editing = ref(false);
const container = ref<HTMLElement | null>(null);
function closePreview() { emit('close'); }
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || document.getElementById('key-launcher-context-menu') || document.getElementById('key-launcher-editor')) return;
  event.preventDefault();
  event.stopPropagation();
  closePreview();
}
onMounted(async () => {
  window.addEventListener('keydown', onKeydown, true);
  await nextTick();
  container.value?.querySelector<HTMLButtonElement>('.base-dialog-head > .icon-button')?.focus({ preventScroll: true });
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown, true));
</script>

<template>
  <Teleport to="body">
    <div ref="container" data-shortcut-panel>
      <BaseDialog
        :label="settingsText('shortcuts.preview.title')"
        :title="settingsText('shortcuts.preview.title')"
        :close-label="settingsText('shortcuts.preview.close')"
        width="min(960px, calc(100vw - 48px))"
        max-height="calc(100vh - 48px)"
        grid-template-rows="auto minmax(0, 1fr)"
        overflow="hidden"
        close-on-overlay
        @close="closePreview"
      >
        <template #header-actions>
          <ShortcutEnableSwitch />
          <button class="edit-keys-button" :class="{ 'is-editing': editing }" type="button" @click="editing = !editing">
            {{ settingsText(editing ? 'shortcuts.preview.doneEditing' : 'shortcuts.preview.editKeys') }}
          </button>
        </template>
        <KeyLauncherPreview :editing="editing" />
      </BaseDialog>
    </div>
  </Teleport>
</template>

<style scoped>
.edit-keys-button.is-editing { color: var(--smw-button-primary-ink, #fff); background: var(--smw-button-primary); }
.edit-keys-button {
  padding: 5px 10px;
  color: inherit;
  border: 1px solid var(--smw-border);
  border-radius: 6px;
  background: var(--smw-bg-input);
}
</style>
