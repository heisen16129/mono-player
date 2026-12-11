<script setup lang="ts">
import { useAppUpdate } from '../composables/useAppUpdate';
const { currentVersion, version, notes, phase, error, received, total, busy, check, download, install } = useAppUpdate();
</script>
<template>
  <section class="update-panel">
    <div class="heading"><strong>程序更新</strong><span>当前版本 {{ currentVersion }}</span></div>
    <p v-if="version">新版本 {{ version }}</p>
    <p v-if="phase === 'latest'" role="status">已经是最新版本</p>
    <pre v-if="notes">{{ notes }}</pre>
    <div v-if="phase === 'downloading'" role="status">
      <progress :value="total ? received : undefined" :max="total || 1" />
      {{ (received / 1048576).toFixed(1) }} MB<span v-if="total"> / {{ (total / 1048576).toFixed(1) }} MB</span>
    </div>
    <p v-if="phase === 'downloaded'">下载完成。安装将退出 Mono，并重新启动程序。</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="actions">
      <button :disabled="busy" @click="check">{{ phase === 'checking' ? '正在检查…' : '检查更新' }}</button>
      <button v-if="phase === 'available'" @click="download">下载更新</button>
      <button v-if="phase === 'downloaded'" @click="install">安装并重启</button>
      <span v-if="phase === 'installing'" role="status">正在安装…</span>
    </div>
  </section>
</template>
<style scoped>
.update-panel { padding: 12px; border: 1px solid var(--smw-border); border-radius: 12px; background: var(--smw-bg-panel); }
.heading, .actions { display: flex; align-items: center; gap: 12px; }
.heading { justify-content: space-between; }
.heading span { color: var(--smw-text-secondary); }
pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 220px; overflow: auto; font: inherit; }
progress { width: 100%; }
.error { color: var(--smw-text-primary); overflow-wrap: anywhere; }
.actions { margin-top: 12px; }
</style>
