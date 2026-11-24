<script setup lang="ts">
import type { SleepTimerService } from '../../../packages/plugin-contracts/src/sleep-timer';
import SleepTimerDialog from './components/SleepTimerDialog.vue';
import { useSleepTimerView } from './useView';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ service: SleepTimerService }>();
const { state, presets } = useSleepTimerView(() => props.service);
</script>
<template>
  <SleepTimerDialog :action="state.action" :hours="state.hours" :minutes="state.minutes" :preset-minutes="presets"
    :is-active="state.timer.isActive" :is-paused="state.timer.isPaused" :is-open="state.dialogOpen" :busy="state.busy"
    @close="service.closeDialog()" @clear="service.clear()" @pause="service.pause()" @resume="service.resume()"
    @set-action="service.setAction($event)" @set-hours="service.setHours($event)" @set-minutes="service.setMinutes($event)"
    @set-preset="service.setPreset($event)" @start="service.start()" />
</template>
