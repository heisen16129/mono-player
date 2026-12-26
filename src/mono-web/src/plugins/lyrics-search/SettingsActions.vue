<script setup lang="ts">
import { usePluginService } from '../remote-client/useService';
import { usePlaybackTrack } from '../playback/useTrack';
import type {} from './index';
const props=defineProps<{close?:()=>void}>();
function open(){service.value?.search.open();props.close?.();}
const service=usePluginService('mono.lyrics-search'),{activeTrack}=usePlaybackTrack();
</script>
<template><button type="button" :disabled="!service || !activeTrack" @click="open">搜索歌词</button><button v-if="activeTrack?.associatedLyrics?.lyrics.length" type="button" @click="service?.associate(activeTrack,null,null)">取消关联歌词</button></template>
