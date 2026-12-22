<script setup lang="ts">
import { readSetting, saveSetting } from '../../../plugin-host/ui/featureSettings';
import { settingsText } from '../../ui-language/settingsText';

function setEnableAppShortcuts(event: Event) {
  saveSetting('enableAppShortcuts', (event.target as HTMLInputElement).checked);
}
</script>

<template>
  <label class="option-row">
    <input type="checkbox" :checked="readSetting('enableAppShortcuts')" @change="setEnableAppShortcuts" />
    {{ settingsText('enable.in.app.shortcuts') }}
  </label>
</template>

<style scoped>
.option-row {
  display: inline-flex;
  gap: 9px;
  align-items: center;
  min-height: 20px;
  color: var(--smw-text-body);
  font: var(--smw-font-control);
}

.option-row input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--smw-button-primary);
}
</style>
