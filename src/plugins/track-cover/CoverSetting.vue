<script setup lang="ts">
import { usePlayerStore } from '../../stores/player';
import { settingsText } from '../ui-language/settingsText';
const player = usePlayerStore();
</script>
<template>
  <label class="option-row">
    <input type="checkbox" :checked="player.settings.showTrackCovers" @change="player.setShowTrackCovers(($event.target as HTMLInputElement).checked)" />
    {{ settingsText('show.artwork') }}
  </label>
</template>
