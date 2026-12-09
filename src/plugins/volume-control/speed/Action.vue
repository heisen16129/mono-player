<script setup lang="ts">
import { computed,ref,onMounted,onScopeDispose } from 'vue';
import type { CorePlayback } from '../../../../packages/plugin-contracts/src/playback';
import type { PlaybackState } from '../../../../packages/plugin-contracts/src/playback-events';
import Control from './components/PlaybackSpeedControl.vue';

const props=defineProps<{playback:CorePlayback}>();
const state=ref<PlaybackState>({currentPath:null,position:0,isPlaying:false,volume:0.72,speed:1});
const pendingSpeed=ref<number>();
const rate=computed(()=>pendingSpeed.value ?? state.value.speed);
let speedRequest=0;
let active=true,revision=0,stop:(()=>void)|undefined;
const report=(error:unknown)=>{if(active)console.warn('Playback control failed',error);};
onMounted(async()=>{try{
 stop=await props.playback.on('state',value=>{revision++;if(active)state.value=value;});
 if(!active){stop();return;}
 const request=revision,value=await props.playback.readState();
 if(active && request===revision)state.value=value;
}catch(error){report(error);}});
onScopeDispose(()=>{active=false;stop?.();});
async function change(value:number){
  const request=++speedRequest;
  pendingSpeed.value=value;
  try{
    await props.playback.setSpeed(value);
    if(!active || request!==speedRequest)return;
    const before=revision;
    const confirmed=await props.playback.readState();
    if(active && request===speedRequest && before===revision)state.value=confirmed;
  }catch(error){
    if(request===speedRequest)report(error);
  }finally{
    if(request===speedRequest)pendingSpeed.value=undefined;
  }
}
</script>
<template><Control :label="`${rate}x`" :rate="rate" @change="change" /></template>
