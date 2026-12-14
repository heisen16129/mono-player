<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { RefreshCw } from '@lucide/vue';
import { useAppUpdate } from '../composables/useAppUpdate';
const { currentVersion, version, notes, phase, error, received, total, busy, check, download, install } = useAppUpdate();
</script>
<template>
  <details class="update-panel">
    <summary>
      <span>{{ settingsText('app.update') }}</span>
      <small>{{ settingsText('app.update.current') }} {{ currentVersion }}</small>
    </summary>
    <div class="update-body">
      <div class="update-status-row">
        <p role="status">{{ phase === 'latest' ? settingsText('app.update.latest') : version ? settingsText('app.update.new') + ' ' + version : settingsText('app.update.available.check') }}</p>
        <button class="secondary-button settings-action" type="button" :disabled="busy" @click="check"><RefreshCw :size="14" :class="{ 'settings-action-spinning': phase === 'checking' }" aria-hidden="true" />{{ phase === 'checking' ? settingsText('app.update.checking') : settingsText('app.update.check') }}</button>
      </div>
      <pre v-if="notes">{{ notes }}</pre>
      <div v-if="phase === 'downloading'" role="status">
        <progress :value="total ? received : undefined" :max="total || 1" />
        {{ (received / 1048576).toFixed(1) }} MB<span v-if="total"> / {{ (total / 1048576).toFixed(1) }} MB</span>
      </div>
      <p v-if="phase === 'downloaded'">{{ settingsText('app.update.downloaded') }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div v-if="['available', 'downloaded', 'installing'].includes(phase)" class="actions">
        <button class="primary-button compact" type="button" v-if="phase === 'available'" @click="download">{{ settingsText('app.update.download') }}</button>
        <button class="primary-button compact" type="button" v-if="phase === 'downloaded'" @click="install">{{ settingsText('app.update.install') }}</button>
        <span v-if="phase === 'installing'" role="status">{{ settingsText('app.update.installing') }}</span>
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
