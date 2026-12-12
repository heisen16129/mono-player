<script setup lang="ts">
import { RefreshCw } from '@lucide/vue';
import { useAppUpdate } from '../composables/useAppUpdate';
const { currentVersion, version, notes, phase, error, received, total, busy, check, download, install } = useAppUpdate();
</script>
<template>
  <details class="update-panel">
    <summary>
      <span>程序更新</span>
      <small>当前版本 {{ currentVersion }}</small>
    </summary>
    <div class="update-body">
      <div class="update-status-row">
        <p role="status">{{ phase === 'latest' ? '已经是最新版本' : version ? '新版本 ' + version : '检查可用更新' }}</p>
        <button class="secondary-button settings-action" type="button" :disabled="busy" @click="check"><RefreshCw :size="14" :class="{ 'settings-action-spinning': phase === 'checking' }" aria-hidden="true" />{{ phase === 'checking' ? '检查中…' : '检查更新' }}</button>
      </div>
      <pre v-if="notes">{{ notes }}</pre>
      <div v-if="phase === 'downloading'" role="status">
        <progress :value="total ? received : undefined" :max="total || 1" />
        {{ (received / 1048576).toFixed(1) }} MB<span v-if="total"> / {{ (total / 1048576).toFixed(1) }} MB</span>
      </div>
      <p v-if="phase === 'downloaded'">下载完成。安装将退出 Mono，并重新启动程序。</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div v-if="['available', 'downloaded', 'installing'].includes(phase)" class="actions">
        <button class="primary-button compact" type="button" v-if="phase === 'available'" @click="download">下载更新</button>
        <button class="primary-button compact" type="button" v-if="phase === 'downloaded'" @click="install">安装并重启</button>
        <span v-if="phase === 'installing'" role="status">正在安装…</span>
      </div>
    </div>
  </details>
</template>
<style scoped>
.update-panel {
  min-width: 0;
  border: 1px solid var(--smw-border);
}
.update-body {
  display: grid;
  gap: 10px;
  color: var(--smw-text-body);
  font: var(--smw-font-caption);
}
p, pre { margin: 0; }
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 220px;
  overflow: auto;
  font: inherit;
}
progress { width: 100%; accent-color: var(--smw-button-primary); }
.error { overflow-wrap: anywhere; }
.update-status-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.update-status-row p { min-width: 0; overflow-wrap: anywhere; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
</style>
