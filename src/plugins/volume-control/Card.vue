<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { AudioOutputDevices } from './composables/useAudioOutputDevices';
const props = defineProps<{ devices: AudioOutputDevices }>();
import Panel from './components/PlaybackAudioOutputSettings.vue';

</script>
<template><Panel :locale="readSetting('locale')" :devices="props.devices" /></template>
