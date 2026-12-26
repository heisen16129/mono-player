<script setup lang="ts">
import { Keyboard } from '@lucide/vue';
import { settingsText } from '../../ui-language/settingsText';
import { usePluginContext } from '../../remote-client/vue';
import { usePlayerStore } from '../../../stores/player';
import type {} from '../services/panel';

const ctx = usePluginContext();
const player = usePlayerStore();
function openPanel() {
  void ctx['mono.shortcuts.panel'].open().catch(error => { player.error = String(error); });
}
</script>

<template>
  <button class="secondary-button compact preview-trigger" type="button" aria-haspopup="dialog" @click="openPanel">
    <Keyboard :size="16" aria-hidden="true" />
    {{ settingsText('shortcuts.preview.open') }}
  </button>
</template>

<style scoped>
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
