<script setup lang="ts">
import { onMounted, onScopeDispose } from 'vue';
import WindowControls from './WindowControls.vue';
import { windowCloseEvents } from '../nativeClose';
import { closeRecoveryWindow } from '../close';
const props = defineProps<{ startupFailed?: boolean }>();
let stop: (() => void) | undefined;
onMounted(() => { stop = windowCloseEvents.register({ priority: 10, enabled: () => Boolean(props.startupFailed),
  handle(event) { event.preventDefault(); return closeRecoveryWindow(true); },
}); });
onScopeDispose(() => stop?.());
</script>
<template><WindowControls :startup-failed="startupFailed" /></template>
