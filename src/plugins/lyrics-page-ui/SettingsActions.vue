<script setup lang="ts">
import { useLyricsPageActions } from './useActions';
import { usePluginService } from '../remote-client/useService';
import { useLyricsViewVisibility } from './composables/useLyricsViewVisibility';
import type {} from './index';
const props=defineProps<{close?:()=>void}>();
const {service,isLyricSyncOpen}=useLyricsPageActions();
const {isLyricsOpen}=useLyricsViewVisibility(usePluginService('mono.lyrics-page-ui.presentation'));
function sync(){service.value?.setSyncOpen(!isLyricSyncOpen.value);props.close?.();}
</script>
<template><button type="button" :disabled="!service || !isLyricsOpen" @click="sync">{{isLyricSyncOpen?'关闭歌词同步':'同步歌词'}}</button></template>
