<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import type { AutoScan } from './autoScan';
import { displayPath } from '../../utils/path';
import { RefreshCw } from '@lucide/vue';
import { onMounted } from 'vue';
const props = defineProps<{monitor:AutoScan}>();
onMounted(() => props.monitor.load());
</script>
<template>
 <details class="general-card" open>
  <summary>{{ settingsText('folder.watch') }}</summary>
  <div class="general-card-body">
  <small>{{ settingsText('folder.watch.description') }}</small>
  <div class="general-switches">
   <button type="button" class="general-switch" role="switch" :aria-checked="monitor.enabled.value"
    @click="monitor.setEnabled(!monitor.enabled.value)">
    {{ settingsText('folder.watch.auto') }} <span class="general-dot" aria-hidden="true"></span>
   </button>
  </div>
  <template v-if="monitor.enabled.value">
   <div v-for="root in monitor.roots.value" :key="root.path" class="watch-root">
    <strong>{{displayPath(root.path)}}</strong>
    <button class="secondary-button settings-action" type="button" :title="settingsText('folder.watch.recheck')" :aria-label="`${settingsText('folder.watch.recheck')}: ${displayPath(root.path)}`" :disabled="!!monitor.scanning.value" @click="monitor.recheck(root.path)"><RefreshCw :size="14" :class="{ 'settings-action-spinning': monitor.scanning.value===root.path }" aria-hidden="true" />{{ monitor.scanning.value===root.path ? settingsText('refreshing') : settingsText('refresh') }}</button>
    <span>{{monitor.scanning.value===root.path?settingsText('folder.watch.scanning'):root.error || (root.watching?settingsText('folder.watch.active'):settingsText('folder.watch.failed'))}}</span>
    <small>{{monitor.lastScan.value[root.path] ? `${settingsText('folder.watch.last')}: ${monitor.lastScan.value[root.path]}` : settingsText('folder.watch.pending')}}</small>
   </div>
   <small v-if="!monitor.roots.value.length">{{ settingsText('folder.watch.empty') }}</small>
  </template>
  <p v-if="monitor.error.value" role="alert">{{monitor.error.value}}</p>
 </div>
 </details>
</template>
<style scoped>
small{display:block;font: var(--smw-font-caption);color:var(--smw-text-muted)}
.watch-root{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;border-top:1px solid var(--smw-border);padding-top:12px;font: var(--smw-font-caption);}.watch-root strong{overflow-wrap:anywhere}.watch-root span,.watch-root small{grid-column:1/-1}p{font: var(--smw-font-caption);color:var(--color-danger,#b42318)}
</style>
