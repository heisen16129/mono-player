<script setup lang="ts">
import { ref,onMounted,onScopeDispose } from 'vue';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { PlaybackState } from '../../../packages/plugin-contracts/src/playback-events';
import Control from './components/VolumeControl.vue';
import { usePlayerStore } from '../../stores/player';
import { t } from '../ui-language/i18n';
const player=usePlayerStore();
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
async function change(value:number){try{await props.playback.setMuted(value===0);await props.playback.setVolume(value/100);}catch(error){report(error);}}
function toggle(){void props.playback.setMuted(!state.value.isMuted).catch(report);}
</script>
<template><Control :is-muted="Boolean(state.isMuted)" :volume="Math.round(state.volume*100)" :mute-label="t(player.settings.locale, 'mute')" :restore-label="t(player.settings.locale, 'restoreVolume')" :volume-label="t(player.settings.locale, 'volume')" @change="change" @toggle-mute="toggle" /></template>
