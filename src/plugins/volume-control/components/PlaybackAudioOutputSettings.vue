<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { computed } from 'vue';
import { ChevronDown, Speaker } from '@lucide/vue';
import { useAudioOutputDevices, type AudioOutputRemote } from '../composables/useAudioOutputDevices';
import PlaybackAudioOutputDeviceSelect from './PlaybackAudioOutputDeviceSelect.vue';
import PlaybackAudioOutputRefreshButton from './PlaybackAudioOutputRefreshButton.vue';

const props = defineProps<{
  remote: AudioOutputRemote;
  locale: import('../../ui-language/types/locale').Locale;
}>();

const {
  error,
  loading,
  selectedDeviceId,
  outputDevices,
  refreshOutputDevices,
  setAudioOutputDevice,
} = useAudioOutputDevices(props.remote);

const selectedDevice = computed(() => outputDevices.value.find((device) => device.id === selectedDeviceId.value));
const outputName = computed(() => !selectedDeviceId.value
  ? (settingsText('system.default'))
  : selectedDevice.value?.name ?? (settingsText('device.unavailable')));

</script>

<template>
  <details class="output-settings" open>
    <summary>
      <span>{{ settingsText('playback.output') }}</span>
      <small>{{ settingsText('audio.output.device') }}</small>
    </summary>
    <div class="output-panel">
      <div class="output-panel-header">
        <span>{{ settingsText('playback.device') }}</span>
        <PlaybackAudioOutputRefreshButton :label="settingsText('refresh')" :disabled="loading" @refresh="refreshOutputDevices" />
      </div>
      <p v-if="error" class="output-error" role="alert">{{ settingsText('audio.output.error') }} {{ error }}</p>
      <PlaybackAudioOutputDeviceSelect
        :devices="outputDevices"
        :locale="locale"
        :value="selectedDeviceId"
        @change="setAudioOutputDevice"
      >
      <span class="output-device">
        <span class="device-icon"><Speaker :size="18" aria-hidden="true" /></span>
        <span class="device-description">
          <strong :title="outputName">{{ settingsText('output') }}{{ outputName }}</strong>
          <small>{{ settingsText('click.to.change.output.device') }}</small>
        </span>
        <ChevronDown :size="14" aria-hidden="true" />
      </span>
      </PlaybackAudioOutputDeviceSelect>
    </div>
  </details>
</template>

<style scoped>
.output-error { margin: 0; color: var(--smw-text-primary); font: var(--smw-font-caption); overflow-wrap: anywhere; }
.output-settings {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-panel);
}

summary {
  position: relative;
  padding-right: 20px;
  list-style: none;
  color: var(--smw-text-primary);
  font: var(--smw-font-section-title);
  cursor: pointer;
}

summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.output-settings[open] > summary::after { content: '▾'; }
summary small {
  display: block;
  margin-top: 3px;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

.output-panel {
  display: grid;
  gap: 8px;
  margin-top: 14px;
  padding: 10px;
  border: 1px solid var(--smw-border);
  border-radius: 10px;
  background: var(--smw-bg-input);
}

.output-panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--smw-text-secondary);
  font: var(--smw-font-section-title);
}

.output-panel-header :deep(button) {
  min-height: 24px;
  padding: 2px 8px;
  font: var(--smw-font-control);
}

.output-device {
  position: relative;
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 14px;
  gap: 9px;
  align-items: center;
  min-height: 60px;
  padding: 9px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  color: var(--smw-text-body);
  background: var(--smw-bg-panel);
  cursor: pointer;
}

.device-icon {
  display: grid;
  place-items: center;
  height: 32px;
  border-radius: 7px;
  background: var(--smw-bg-selected);
}

.device-description { min-width: 0; }
.device-description strong {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: var(--smw-font-nav);
}
.device-description small {
  display: block;
  margin-top: 4px;
  font: var(--smw-font-caption);
  color: var(--smw-text-secondary);
}

.output-device:hover { border-color: var(--smw-text-muted); }
</style>
