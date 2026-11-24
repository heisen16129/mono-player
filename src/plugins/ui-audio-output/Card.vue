<script setup lang="ts">
import type { AudioOutputRemote } from '../../composables/useAudioOutputDevices';
const props = defineProps<{ remote: AudioOutputRemote }>();
import Panel from './components/PlaybackAudioOutputSettings.vue';
import {usePlayerStore} from '../../stores/player';
const player=usePlayerStore();
</script>
<template><Panel :locale="player.settings.locale" :remote="props.remote" /></template>
