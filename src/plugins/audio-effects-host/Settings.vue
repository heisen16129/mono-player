<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { SlotOutlet } from '../ui-slots/renderer';
import type { AudioHostRemote, AudioHostState } from './types';
const props=defineProps<{remote:AudioHostRemote}>();
const state=ref<AudioHostState>();
const error=ref('');
let stopped=false,unsubscribe:(()=>Promise<void>)|undefined;
let revision=0;
async function refresh(){
 const current=++revision;
 try{const value=await props.remote.getState<AudioHostState>({});if(!stopped&&current===revision){state.value=value;error.value='';}}
 catch(cause){if(!stopped)error.value=String(cause);}
}
onMounted(async()=>{
 try{const subscription=await props.remote.$subscribe('changed',refresh);if(stopped){await subscription.close();return;}unsubscribe=()=>subscription.close();await refresh();}
 catch(cause){if(!stopped)error.value=String(cause);}
});
onUnmounted(()=>{stopped=true;void unsubscribe?.();});
</script>
<template>
 <details class="audio-host-settings">
  <summary><span>音频效果器</span><small>调节频段均衡与音频效果。</small></summary>
  <div v-if="state" class="host-options">
   <SlotOutlet v-if="state.selectedId" name="audio-effects.panels" :entry-key="state.selectedId" />
  </div>
  <p v-if="error" role="alert">{{error}}</p>
 </details>
</template>
<style scoped>
.audio-host-settings{padding:12px;border:1px solid var(--smw-border);border-radius:12px;background:var(--smw-bg-panel);color:var(--smw-text-primary)}summary{position:relative;padding-right:24px;list-style:none;cursor:pointer;font: var(--smw-font-section-title);}summary::-webkit-details-marker{display:none}summary small,.status{display:block;margin-top:3px;font: var(--smw-font-caption);color:var(--smw-text-secondary)}.host-options{display:grid;gap:10px;margin-top:12px}[role=alert]{font: var(--smw-font-caption);color:var(--smw-text-secondary)}
</style>
