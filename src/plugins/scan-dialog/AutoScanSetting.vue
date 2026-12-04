<script setup lang="ts">
import type { AutoScan } from './autoScan';
import { displayPath } from '../../utils/path';
import { RefreshCw } from '@lucide/vue';
import { onMounted } from 'vue';
const props = defineProps<{monitor:AutoScan}>();
onMounted(() => props.monitor.load());
</script>
<template>
 <details class="folder-watch-card" open>
  <summary>本地文件夹监视</summary>
  <div class="watch-body">
  <small>文件增删改时自动扫描并更新曲库</small>
  <div class="watch-options" role="group" aria-label="自动扫描已导入文件夹">
   <button type="button" :aria-pressed="monitor.enabled.value" @click="monitor.setEnabled(true)">开启</button>
   <button type="button" :aria-pressed="!monitor.enabled.value" @click="monitor.setEnabled(false)">关闭</button>
  </div>
  <template v-if="monitor.enabled.value">
   <div v-for="root in monitor.roots.value" :key="root.path" class="watch-root">
    <strong>{{displayPath(root.path)}}</strong>
    <button class="watch-recheck" type="button" title="重新检查文件夹" :aria-label="`重新检查文件夹：${displayPath(root.path)}`" :disabled="!!monitor.scanning.value" @click="monitor.recheck(root.path)"><RefreshCw :size="16" aria-hidden="true" /></button>
    <span>{{monitor.scanning.value===root.path?'正在扫描':root.error || (root.watching?'正在监视此文件夹及子目录':'监视失败')}}</span>
    <small>{{monitor.lastScan.value[root.path] ? `最近扫描：${monitor.lastScan.value[root.path]}` : '尚未自动扫描'}}</small>
   </div>
   <small v-if="!monitor.roots.value.length">尚无已导入文件夹</small>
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
.watch-root{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;border-top:1px solid var(--smw-border);padding-top:12px;font: var(--smw-font-caption);}.watch-root strong{overflow-wrap:anywhere}.watch-root span,.watch-root small{grid-column:1/-1}.watch-recheck{display:grid;place-items:center;width:28px;height:28px;border:1px solid var(--smw-border);border-radius:50%;background:transparent;color:var(--smw-text-secondary);padding:0;cursor:pointer}.watch-recheck:hover:not(:disabled){background:var(--smw-bg-hover)}.watch-recheck:disabled{opacity:.5;cursor:default}p{font: var(--smw-font-caption);color:var(--color-danger,#b42318)}
</style>
