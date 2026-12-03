<script setup lang="ts">
import { PlayCircle } from '@lucide/vue';
import { usePlayerStore } from '../../stores/player';
import { useNotifications } from '../notifications/composables/useNotifications';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../downloads-ui/menu';
import type { Track } from '../../types/music';
import { getErrorMessage } from '../../utils/error';
defineProps<{track:Track|null}>();
const player=usePlayerStore(),ctx=usePluginContext(),{notify}=useNotifications();
async function run(track:Track) { ctx.get('mono.downloads-ui.menu')?.close(); try {await player.requirePlayback().insertNext(track);}catch(error){notify(getErrorMessage(error));} }
</script>
<template><button v-if="track" type="button" role="menuitem" @click="run(track)"><PlayCircle :size="16" />下一首播放</button></template>
