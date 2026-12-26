<script setup lang="ts">
import SleepTimerStatusPopover from './SleepTimerStatusPopover.vue';
import SleepTimerTriggerButton from './SleepTimerTriggerButton.vue';

defineProps<{
  executeAtLabel: string;
  isActive: boolean;
  isPaused: boolean;
  isStatusOpen: boolean;
  progressPercent: number;
  remainingLabel: string;
}>();

defineEmits<{
  clear: [];
  closeStatus: [];
  pause: [];
  resume: [];
  toggle: [];
}>();
</script>

<template>
  <div class="sleep-timer-control">
    <SleepTimerStatusPopover
      v-if="isStatusOpen"
      :execute-at-label="executeAtLabel"
      :is-paused="isPaused"
      :progress-percent="progressPercent"
      :remaining-label="remainingLabel"
      @clear="$emit('clear')"
      @close="$emit('closeStatus')"
      @pause="$emit('pause')"
      @resume="$emit('resume')"
    />

    <SleepTimerTriggerButton
      :is-active="isActive"
      :is-paused="isPaused"
      :remaining-label="remainingLabel"
      @toggle="$emit('toggle')"
    />
  </div>

</template>

<style scoped>
.sleep-timer-control {
  position: relative;
  display: grid;
  place-items: center;
}

</style>
