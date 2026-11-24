<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import { useBaseDialog } from '../../base-dialog/vue';
const BaseDialog = useBaseDialog();
import SleepTimerActionOptions from './SleepTimerActionOptions.vue';
import SleepTimerCustomTimeInputs from './SleepTimerCustomTimeInputs.vue';
import SleepTimerDivider from './SleepTimerDivider.vue';
import SleepTimerDialogFooter from './SleepTimerDialogFooter.vue';
import SleepTimerPresetGrid from './SleepTimerPresetGrid.vue';
import SleepTimerSectionLabel from './SleepTimerSectionLabel.vue';

defineProps<{
  action: 'stop' | 'exit' | 'finishTrack';
  hours: number;
  isActive: boolean;
  isOpen: boolean;
  isPaused: boolean;
  minutes: number;
  presetMinutes: readonly number[];
  busy?: boolean;
}>();

const emit = defineEmits<{
  clear: [];
  close: [];
  pause: [];
  resume: [];
  setAction: [action: 'stop' | 'exit' | 'finishTrack'];
  setHours: [value: number];
  setMinutes: [value: number];
  setPreset: [minutes: number];
  start: [];
}>();

</script>

<template>
  <Teleport to="body">
    <BaseDialog
      v-if="isOpen"
      :label="uiText('定时关闭')"
      :close-label="uiText('关闭')"
      close-on-overlay
      :title="uiText('定时关闭')"
      panel-class="sleep-timer-dialog"
      width="min(478px, calc(100vw - 28px))"
      :z-index="500"
      @close="emit('close')"
    >
      <fieldset class="sleep-timer-dialog-body" :disabled="busy">
        <SleepTimerSectionLabel>{{ uiText('选择时长') }}</SleepTimerSectionLabel>
        <SleepTimerPresetGrid :hours="hours" :minutes="minutes" :preset-minutes="presetMinutes" @set-preset="emit('setPreset', $event)" />

        <SleepTimerDivider />

        <SleepTimerCustomTimeInputs :hours="hours" :minutes="minutes" @set-hours="emit('setHours', $event)" @set-minutes="emit('setMinutes', $event)" />

        <SleepTimerSectionLabel>{{ uiText('结束时执行') }}</SleepTimerSectionLabel>
        <SleepTimerActionOptions :action="action" @set-action="emit('setAction', $event)" />

        <SleepTimerDialogFooter
          :is-active="isActive"
          :is-paused="isPaused"
          @clear="emit('clear')"
          @close="emit('close')"
          @pause="emit('pause')"
          @resume="emit('resume')"
          @start="emit('start')"
        />
      </fieldset>
    </BaseDialog>
  </Teleport>
</template>

<style scoped>
:global(.sleep-timer-dialog) {
  color: var(--smw-text-primary);
}

.sleep-timer-dialog-body {
  border: 0;
  margin: 0;
  min-width: 0;
  display: grid;
  gap: 14px;
  padding: 16px;
}

</style>
