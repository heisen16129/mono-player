<script setup lang="ts">
import type { SleepTimerService } from '../../../packages/plugin-contracts/src/sleep-timer';
import SleepTimerControl from './components/SleepTimerControl.vue';
import { useSleepTimerView } from './useView';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ service: SleepTimerService }>();
const { state, remaining, executeAt, progress } = useSleepTimerView(() => props.service);
</script>
<template>
  <SleepTimerControl
    :is-active="state.timer.isActive" :is-paused="state.timer.isPaused" :is-status-open="state.statusOpen"
    :execute-at-label="executeAt" :remaining-label="remaining" :progress-percent="progress"
    @toggle="service.toggle()" @close-status="service.closeStatus()" @clear="service.clear()" @pause="service.pause()" @resume="service.resume()" />
</template>
