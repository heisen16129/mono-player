<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue';
import { builtinPluginHost, bootstrapTray } from '../../../services/builtinPluginHost';
import { createTraySession } from '../session';

const session=createTraySession({...builtinPluginHost,bootstrapTray});
const surface=shallowRef<Awaited<typeof session.ready>>();
const failed=shallowRef(false);
let disposed=false;
void session.ready.then(value=>{if(!disposed){surface.value=value;failed.value=!value;}}).catch(()=>{if(!disposed)failed.value=true;});
onBeforeUnmount(()=>{disposed=true;surface.value=undefined;void session.dispose().catch(()=>console.warn('Tray service cleanup failed'));});
</script>

<template>
  <component v-if="surface" :is="surface.component" :service="surface.service" />
  <p v-else-if="failed" role="alert">托盘插件未能启动，请重启程序后再试。</p>
</template>
