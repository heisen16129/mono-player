<script setup lang="ts">
import type { AudioOutputDevices } from './composables/useAudioOutputDevices';
const props = defineProps<{ devices: AudioOutputDevices }>();
import Panel from './components/PlaybackAudioOutputSettings.vue';

</script>
<template><Panel :devices="props.devices" /></template>
