<script setup lang="ts">
import { ref,onMounted,onScopeDispose } from 'vue';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { PlaybackState } from '../../../packages/plugin-contracts/src/playback-events';
import Control from './components/PlaybackSpeedControl.vue';

const props=defineProps<{playback:CorePlayback}>();
const state=ref<PlaybackState>({currentPath:null,position:0,isPlaying:false,volume:0.72,speed:1});
let active=true,revision=0,stop:(()=>void)|undefined;
const report=(error:unknown)=>{if(active)console.warn('Playback control failed',error);};
onMounted(async()=>{try{
 stop=await props.playback.on('state',value=>{revision++;if(active)state.value=value;});
 if(!active){stop();return;}
 const request=revision,value=await props.playback.readState();
 if(active && request===revision)state.value=value;
}catch(error){report(error);}});
onScopeDispose(()=>{active=false;stop?.();});
function change(value:number){void props.playback.setSpeed(value).catch(report);}
</script>
<template><Control :label="`${state.speed}x`" :rate="state.speed" @change="change" /></template>
