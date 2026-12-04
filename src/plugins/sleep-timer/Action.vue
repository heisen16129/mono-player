<script setup lang="ts">
import type { SleepTimerService } from '../../../packages/plugin-contracts/src/sleep-timer';
import SleepTimerControl from './components/SleepTimerControl.vue';
import { useSleepTimerView } from './useView';
import { loadSettingsGroups } from '../../plugin-host/ui/featureSettings';
import { useNotifications } from '../notifications/composables/useNotifications';
import { getErrorMessage } from '../../utils/error';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ service: SleepTimerService }>();
const { state, remaining, executeAt, progress } = useSleepTimerView(() => props.service);
const { notify } = useNotifications();
async function toggle() {
  const service = props.service;
  if (!state.value.timer.isActive && !state.value.timer.isPaused) {
    try { await loadSettingsGroups(['mono.sleep-timer']); }
    catch (error) { notify(`定时关闭设置读取失败：${getErrorMessage(error)}`, 'error'); return; }
  }
  if (props.service === service) service.toggle();
}
</script>
<template>
  <SleepTimerControl
    :is-active="state.timer.isActive" :is-paused="state.timer.isPaused" :is-status-open="state.statusOpen"
    :execute-at-label="executeAt" :remaining-label="remaining" :progress-percent="progress"
    @toggle="toggle" @close-status="service.closeStatus()" @clear="service.clear()" @pause="service.pause()" @resume="service.resume()" />
</template>
