<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import { ref } from 'vue';
import { usePlaybackModeController } from '../../modeContext';
import { usePlaybackMode, playbackModeLabel } from '../../useMode';
import type { PlaybackMode } from '../../../../../packages/plugin-contracts/src/playback';
const service = usePlaybackModeController();
const mode = usePlaybackMode(() => service);
const error = ref('');
const emit = defineEmits<{ selected: [] }>();
async function select(value: PlaybackMode) {
  error.value = '';
  try { await service.set(value); emit('selected'); }
  catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason); }
}
</script>

<template>
  <div class="tray-menu-mode">
    <button type="button">
      <span>播放模式</span>
      <ChevronRight :size="15" />
    </button>
    <div class="tray-menu-submenu">
      <button v-for="value in (['shuffle', 'repeat', 'fixed'] as const)" :key="value" type="button" role="menuitemradio" :aria-checked="mode === value" @click="select(value)">{{ playbackModeLabel(value, 'zh-CN') }}</button>
      <span v-if="error" role="alert">{{ error }}</span>
    </div>
  </div>
</template>

<style scoped>
.tray-menu-mode {
  position: relative;
}

.tray-menu-mode > button,
.tray-menu-submenu button {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  color: var(--smw-text-body);
  background: transparent;
  font: inherit;
  font-size: 13px;
  line-height: 1;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
}

.tray-menu-mode:hover > button,
.tray-menu-submenu button:hover {
  background: var(--smw-bg-hover);
}

.tray-menu-mode > button {
  justify-content: space-between;
  width: 100%;
}

.tray-menu-submenu {
  position: absolute;
  right: 0;
  bottom: 100%;
  z-index: 1;
  display: none;
  width: 116px;
  padding: 6px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--smw-bg-workspace) 97%, transparent);
  box-shadow: 0 12px 30px rgb(0 0 0 / 16%);
}

.tray-menu-mode:hover .tray-menu-submenu {
  display: grid;
}

.tray-menu-submenu button {
  justify-content: flex-start;
  padding: 0 9px;
  white-space: nowrap;
}
</style>
