<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { AudioOutputRemote } from './composables/useAudioOutputDevices';
const props = defineProps<{ remote: AudioOutputRemote }>();
import Panel from './components/PlaybackAudioOutputSettings.vue';

</script>
<template><Panel :locale="readSetting('locale')" :remote="props.remote" /></template>
