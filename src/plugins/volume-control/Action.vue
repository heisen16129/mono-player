<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { ref,onMounted,onScopeDispose } from 'vue';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import type { PlaybackState } from '../../../packages/plugin-contracts/src/playback-events';
import Control from './components/VolumeControl.vue';
import { t } from '../ui-language/i18n';

const props=defineProps<{remote:RemoteNamespace<'readState', 'state'>; output:RemoteNamespace<'setVolume' | 'setMuted', never>}>();
const state=ref<PlaybackState>({currentPath:null,position:0,isPlaying:false,volume:0.72,speed:1});
const pendingVolume=ref<number>();
let volumeRequest=0;
let volumeWrite=Promise.resolve();
let active=true,revision=0,stop:(()=>void)|undefined;
const report=(error:unknown)=>{if(active)console.warn('Playback control failed',error);};
onMounted(async()=>{try{
 const subscription = await props.remote.$subscribe('state', value => { revision++; if(active)state.value=value as PlaybackState; });
 void subscription.done.catch(report);
 stop = () => { void subscription.close().catch(report); };
 if(!active){stop();return;}
 const request=revision,value=await props.remote.readState<PlaybackState>({});
 if(active && request===revision)state.value=value;
}catch(error){report(error);}});
onScopeDispose(()=>{active=false;stop?.();});
async function change(value:number){
  const request=++volumeRequest;
  pendingVolume.value=value;
  try{
    const write = volumeWrite.then(async () => {
      if (active && request === volumeRequest) await props.output.setVolume({ volume: value/100 });
    });
    volumeWrite = write.catch(() => {});
    await write;
    if(!active || request!==volumeRequest)return;
    const before=revision;
    const confirmed=await props.remote.readState<PlaybackState>({});
    if(active && request===volumeRequest && before===revision)state.value=confirmed;
  }catch(error){
    if(request===volumeRequest)report(error);
  }finally{
    if(request===volumeRequest)pendingVolume.value=undefined;
  }
}
function toggle(){void props.output.setMuted({ muted: !state.value.isMuted }).catch(report);}
</script>
<template><Control :is-muted="pendingVolume === undefined && Boolean(state.isMuted)" :volume="pendingVolume ?? Math.round(state.volume*100)" :mute-label="t(readSetting('locale'), 'mute')" :restore-label="t(readSetting('locale'), 'restoreVolume')" :volume-label="t(readSetting('locale'), 'volume')" @change="change" @toggle-mute="toggle" /></template>
