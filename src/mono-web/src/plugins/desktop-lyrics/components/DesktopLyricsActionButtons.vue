<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import { Lock, Pause, Play, SkipBack, SkipForward, Unlock, X } from '@lucide/vue';

defineProps<{
  isLocked: boolean;
  isPlaying: boolean;
}>();

const emit = defineEmits<{
  close: [];
  next: [];
  previous: [];
  toggleLocked: [];
  togglePlay: [];
}>();
</script>

<template>
  <span class="desktop-lyrics-actions">
    <button type="button" @pointerdown.stop :aria-label="isLocked ? uiText('解锁') : uiText('锁定')" :title="isLocked ? uiText('解锁') : uiText('锁定')" @click="emit('toggleLocked')">
      <Lock v-if="isLocked" :size="17" />
      <Unlock v-else :size="17" />
    </button>
    <button v-if="!isLocked" type="button" @pointerdown.stop :aria-label="uiText('上一首')" :title="uiText('上一首')" @click="emit('previous')">
      <SkipBack :size="17" />
    </button>
    <button v-if="!isLocked" type="button" @pointerdown.stop :aria-label="isPlaying ? uiText('暂停') : uiText('播放')" :title="isPlaying ? uiText('暂停') : uiText('播放')" @click="emit('togglePlay')">
      <Pause v-if="isPlaying" :size="18" />
      <Play v-else :size="18" />
    </button>
    <button v-if="!isLocked" type="button" @pointerdown.stop :aria-label="uiText('下一首')" :title="uiText('下一首')" @click="emit('next')">
      <SkipForward :size="17" />
    </button>
    <button v-if="!isLocked" type="button" @pointerdown.stop :aria-label="uiText('关闭')" :title="uiText('关闭')" @click="emit('close')">
      <X :size="18" />
    </button>
  </span>
</template>

<style scoped>
.desktop-lyrics-actions {
  display: inline-flex;
  grid-column: 2;
  gap: 14px;
  align-items: center;
  justify-content: center;
}

.desktop-lyrics-actions button {
  display: grid;
  width: 24px;
  height: 24px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: rgba(255, 255, 255, 0.96);
  background: rgba(120, 120, 120, 0.32);
  cursor: pointer;
}

.desktop-lyrics-actions button:hover {
  color: #fff;
  background: rgba(90, 90, 90, 0.48);
}
</style>
