<script setup lang="ts">
import { usePlayerStore } from '../../stores/player';
import { settingsText } from '../ui-language/settingsText';
const player = usePlayerStore();
function change(event: Event) {
  player.setEnableTrackDurationRefresh((event.target as HTMLInputElement).checked);
}
</script>

<template>
  <label class="option-row">
    <input type="checkbox" :checked="player.settings.enableTrackDurationRefresh" @change="change" />
    {{ settingsText('refresh.duration') }}
  </label>
</template>

<style scoped>
.option-row { display: inline-flex; align-items: center; gap: 4px; padding: 8px 6px; color: var(--smw-text-body); font: var(--smw-font-control); white-space: nowrap; }
input { width: 16px; height: 16px; margin: 0; accent-color: var(--smw-button-primary); }
</style>
