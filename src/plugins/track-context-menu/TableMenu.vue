<script setup lang="ts">
import { watch } from 'vue';
import type { TableMenuRequest } from '../track-table/types/contextMenu';
import { useTrackActions } from './useTrackActions';
const props=defineProps<{request:TableMenuRequest}>(),actions=useTrackActions();
watch(()=>props.request,request=>actions.openMenu(request.track,request.x,request.y),{immediate:true,flush:'sync'});
</script>
<template></template>
