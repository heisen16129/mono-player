<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { useWindowDrag } from '../../../composables/useWindowDrag';
import { restoreBuiltinConfiguration } from '../../loader/builtinHost';
import { hostClient } from '../../../platform/host';
const connection = shallowRef(hostClient.connectionStatus);
const stopConnection = hostClient.onConnectionStatus?.(status => { connection.value = status; });
onScopeDispose(() => stopConnection?.());
const connectionFailed = computed(() => connection.value && ['unavailable', 'unauthorized', 'disconnected', 'stopped'].includes(connection.value.state));
const retryableConnection = computed(() => connection.value?.state === 'disconnected');
const refreshableConnection = computed(() => connection.value?.state === 'unavailable');
const connectionTitle = computed(() => connection.value?.state === 'unauthorized' ? '需要重新授权 Mono 服务' : '未连接 Mono 服务');
const { startWindowDrag } = useWindowDrag();
const restoring = ref(false);
const error = ref('');
function reload() { window.location.reload(); }
function retryConnection() { hostClient.reconnect?.(); }
async function restore() {
  restoring.value = true;
  error.value = '';
  try {
    await restoreBuiltinConfiguration();
    reload();
  } catch {
    error.value = '恢复失败，请重启 Mono 后重试。';
    restoring.value = false;
  }
}
</script>

<template>
  <main class="plugin-ui-recovery" role="alert">
    <div class="recovery-window-drag" aria-hidden="true" @mousedown="startWindowDrag" />
    <h1>{{ connectionFailed ? connectionTitle : 'Mono 界面未能启动' }}</h1>
    <p>{{ connectionFailed ? connection?.message : '内置界面插件加载失败，请重新加载。' }}</p>
    <p v-if="connection?.state === 'unauthorized'">请从 Mono 重新打开授权页面。</p>
    <button v-if="retryableConnection" type="button" @click="retryConnection">立即重试</button>
    <button v-else-if="refreshableConnection" type="button" @click="reload">刷新页面</button>
    <button v-else-if="!connectionFailed" type="button" @click="reload">重新加载</button>
    <button v-if="!connectionFailed" type="button" :disabled="restoring" @click="restore">恢复内置界面</button>
    <p v-if="error">{{ error }}</p>
  </main>
</template>

<style scoped>
.plugin-ui-recovery {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 16px;
  background: var(--smw-startup-bg, var(--smw-bg-canvas, #f7faff));
  color: var(--smw-text-primary, #1d1d1f);
  font: var(--smw-font-body, 400 14px/20px system-ui, sans-serif);
}
.plugin-ui-recovery h1 { font: var(--smw-font-page-title, 600 28px/36px system-ui, sans-serif); }
.recovery-window-drag {
  position: absolute;
  top: 0;
  left: 0;
  right: 112px;
  height: 40px;
}
.plugin-ui-recovery p { font: var(--smw-font-body, 400 14px/20px system-ui, sans-serif); color: var(--smw-text-secondary, #86868b); }
.plugin-ui-recovery button {
  padding: 8px 16px;
  cursor: pointer;
  color: inherit;
  background: var(--smw-bg-input, #fff);
  border: 1px solid var(--smw-border, #e2edf8);
  border-radius: 6px;
  font: var(--smw-font-control, 600 13px/18px system-ui, sans-serif);
}
.plugin-ui-recovery button:hover:not(:disabled) {
  background: var(--smw-bg-hover, #f1f7ff);
  border-color: var(--smw-button-primary, #4a90e2);
}
.plugin-ui-recovery button:focus-visible {
  outline: 2px solid var(--smw-button-primary, #4a90e2);
  outline-offset: 3px;
}
.plugin-ui-recovery button:disabled { opacity: 0.5; cursor: default; }

</style>
