<script setup lang="ts">
import { usePlayerStore } from '../../stores/player';
const player = usePlayerStore();
</script>
<template>
  <label class="dock-mode-setting">播放栏显示
    <select :value="player.settings.lyricsDockMode" @change="player.setLyricsDockMode(($event.target as HTMLSelectElement).value as 'always' | 'hover-tools' | 'hidden')">
      <option value="always">始终显示</option>
      <option value="hover-tools">下栏常显，上栏悬停显示</option>
      <option value="hidden">隐藏播放栏</option>
    </select>
  </label>
</template>
<style scoped>
.dock-mode-setting { display: grid; gap: 8px; padding: 10px 16px; }
select { width: 100%; min-width: 0; padding: 8px; border: 1px solid var(--smw-border-soft); border-radius: 6px; color: inherit; background: var(--smw-bg-panel); font: inherit; }
</style>
