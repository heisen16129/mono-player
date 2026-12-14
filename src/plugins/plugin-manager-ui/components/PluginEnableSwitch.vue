<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';

defineProps<{ name: string; enabled: boolean; disabled: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <button class="plugin-switch" type="button" role="switch" :aria-label="name"
    :aria-checked="enabled" :title="settingsText(enabled ? 'ui.disable' : 'ui.enable')"
    :disabled="disabled" @click.stop="emit('toggle')" />
</template>

<style scoped>
.plugin-switch {
  flex: none;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-selected);
  cursor: pointer;
}
.plugin-switch::before {
  content: '';
  display: block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--smw-text-secondary);
}
.plugin-switch[aria-checked='true'] {
  background: var(--smw-button-primary);
  border-color: var(--smw-button-primary);
}
.plugin-switch[aria-checked='true']::before {
  transform: translateX(16px);
  background: var(--smw-button-primary-text, #fff);
}
.plugin-switch:disabled { opacity: .45; cursor: default; }
.plugin-switch:focus-visible { outline: 2px solid var(--smw-text-primary); outline-offset: 2px; }
</style>
