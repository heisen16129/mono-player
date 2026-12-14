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
 <details class="folder-watch-card" open>
  <summary>{{ settingsText('folder.watch') }}</summary>
  <div class="watch-body">
  <small>{{ settingsText('folder.watch.description') }}</small>
  <div class="watch-options" role="group" :aria-label="settingsText('folder.watch.auto')">
   <button type="button" :aria-pressed="monitor.enabled.value" @click="monitor.setEnabled(true)">{{ settingsText('toggle.on') }}</button>
   <button type="button" :aria-pressed="!monitor.enabled.value" @click="monitor.setEnabled(false)">{{ settingsText('toggle.off') }}</button>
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
.folder-watch-card{min-width:0;border:1px solid var(--smw-border);border-radius:12px;padding:12px;background:var(--smw-bg-panel)}
summary{position:relative;padding-right:20px;list-style:none;color:var(--smw-text-primary);font: var(--smw-font-section-title);cursor:pointer}
summary::-webkit-details-marker{display:none}summary::after{content:'▸';position:absolute;right:0;top:0}.folder-watch-card[open]>summary::after{content:'▾'}
.watch-body{display:grid;gap:12px;margin-top:14px}
.watch-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.watch-options button{min-height:36px;padding:8px 12px;border:1px solid var(--smw-border);background:transparent;color:var(--smw-text-body);font: var(--smw-font-control);cursor:pointer}
.watch-options button:first-child{border-radius:8px 0 0 8px}.watch-options button:last-child{margin-left:-1px;border-radius:0 8px 8px 0}
.watch-options button[aria-pressed="true"]{position:relative;border-color:var(--smw-button-primary);color:var(--smw-text-primary);font-weight: var(--smw-font-weight-semibold);background:var(--smw-bg-selected)}
small{display:block;font: var(--smw-font-caption);color:var(--smw-text-muted)}
.watch-root{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;border-top:1px solid var(--smw-border);padding-top:12px;font: var(--smw-font-caption);}.watch-root strong{overflow-wrap:anywhere}.watch-root span,.watch-root small{grid-column:1/-1}p{font: var(--smw-font-caption);color:var(--color-danger,#b42318)}
</style>
