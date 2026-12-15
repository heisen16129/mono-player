<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
defineProps<{
  isActive: boolean;
  isPaused: boolean;
}>();

const emit = defineEmits<{
  clear: [];
  close: [];
  pause: [];
  resume: [];
  start: [];
}>();
</script>

<template>
  <footer class="sleep-timer-dialog-footer mono-dialog-actions">
    <button class="secondary-button" v-if="isActive || isPaused" type="button" @click="isPaused ? emit('resume') : emit('pause')">
      {{ isPaused ? uiText('继续计时') : uiText('暂停计时') }}
    </button>
    <button class="secondary-button" v-else type="button" @click="emit('close')">{{ uiText('取消') }}</button>
    <button class="secondary-button" v-if="isActive || isPaused" type="button" @click="emit('clear')">{{ uiText('取消定时') }}</button>
    <button class="confirm-button" type="button" @click="emit('start')">{{ uiText('确认开启') }}</button>
  </footer>
</template>

<style scoped>
.sleep-timer-dialog-footer {
  margin: 0 -16px -16px;
}
</style>
