<script setup lang="ts">
import { Keyboard } from '@lucide/vue';
import { nextTick, ref, watch } from 'vue';
import { useBaseDialog } from '../../base-dialog/vue';
import { settingsText } from '../../ui-language/settingsText';
import KeyLauncherPreview from './KeyLauncherPreview.vue';
import ShortcutEnableSwitch from './ShortcutEnableSwitch.vue';

const BaseDialog = useBaseDialog();
const shown = ref(false);
const editing = ref(false);
const trigger = ref<HTMLButtonElement | null>(null);
const container = ref<HTMLElement | null>(null);

function closePreview() {
  shown.value = false;
  editing.value = false;
  void nextTick(() => trigger.value?.focus({ preventScroll: true }));
}

watch(shown, async (open, _previous, onCleanup) => {
  if (!open) return;
  let cancelled = false;
  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || document.getElementById('key-launcher-context-menu') || document.getElementById('key-launcher-editor')) return;
    event.preventDefault();
    event.stopPropagation();
    closePreview();
  }
  window.addEventListener('keydown', onKeydown, true);
  onCleanup(() => {
    cancelled = true;
    window.removeEventListener('keydown', onKeydown, true);
  });
  await nextTick();
  if (!cancelled) container.value?.querySelector<HTMLButtonElement>('.base-dialog-head > .icon-button')?.focus({ preventScroll: true });
});
</script>

<template>
  <button ref="trigger" class="secondary-button compact preview-trigger" type="button" aria-haspopup="dialog" @click="shown = true">
    <Keyboard :size="16" aria-hidden="true" />
    {{ settingsText('shortcuts.preview.open') }}
  </button>
  <Teleport to="body">
    <div v-if="shown" ref="container">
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

.preview-trigger {
  width: 100%;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  font: var(--smw-font-control);
}

</style>
