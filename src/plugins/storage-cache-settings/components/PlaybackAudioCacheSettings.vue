<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { computed } from 'vue';
import { readSetting, saveSetting } from '../../../plugin-host/ui/featureSettings';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { useAudioCacheSettings, type CachePanelState, type CacheRemote } from '../composables/useAudioCacheSettings';
import PlaybackAudioCacheDirectorySetting from './PlaybackAudioCacheDirectorySetting.vue';
import PlaybackAudioCacheManagement from './PlaybackAudioCacheManagement.vue';
import CacheDirectoryBreakdown from './CacheDirectoryBreakdown.vue';
import GeneralDownloadDirectorySetting from './GeneralDownloadDirectorySetting.vue';

const props = defineProps<{ remote: CacheRemote; state: CachePanelState }>();
const locale = computed(() => readSetting('locale'));
const { notify } = useNotifications();
const {
  cacheUsedLabel, cacheStatus, directory, cachePending, cacheError, cacheSnapshot, setAudioCacheDir, chooseAudioCacheDir,
  useDefaultCacheDir, useSystemTempCacheDir, clearAudioCache,
} = useAudioCacheSettings(props.remote, props.state, notify);
</script>

<template>
  <details class="cache-storage" open>
    <summary>
      <span>{{ settingsText('storage.cache') }}</span>
      <small>{{ settingsText('download.location.and.cache.usage') }}</small>
    </summary>
    <div class="cache-storage-body">
  <GeneralDownloadDirectorySetting
    :download-dir="readSetting('downloadDir')"
    :locale="locale"
    :set-download-dir="value => saveSetting('downloadDir', value)"
  />

      <div class="cache-overview">
        <strong>{{ settingsText('cache.directory') }}</strong>
        <strong>{{ settingsText('used') }} {{ cacheUsedLabel }}</strong>
      </div>
      <small v-if="cacheSnapshot" class="cache-file-count">{{ cacheStatus.files }} {{ settingsText('cached.files') }}</small>
      <small v-else-if="cachePending" class="cache-file-count" role="status">{{ settingsText('loading') }}</small>
      <small v-else-if="cacheError" class="cache-file-count" role="alert">{{ cacheError }}</small>
  <PlaybackAudioCacheDirectorySetting
    :audio-cache-dir="directory?.path ?? ''"
    :choose-audio-cache-dir="chooseAudioCacheDir"
    :use-default-cache-dir="useDefaultCacheDir"
    :use-system-temp-cache-dir="useSystemTempCacheDir"
    :locale="locale"
    :set-audio-cache-dir="setAudioCacheDir"
  />


  <CacheDirectoryBreakdown :directories="cacheStatus.directories" :locale="locale" />

  <PlaybackAudioCacheManagement
    :audio-cache-max-mb="readSetting('audioCacheMaxMb')"
    :cache-used-label="cacheUsedLabel"
    :clear-audio-cache="clearAudioCache"
    :locale="locale"
    :set-audio-cache-max-mb="value => saveSetting('audioCacheMaxMb', value)"
  />
    </div>
  </details>
</template>

<style scoped>
.cache-storage {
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
  cursor: pointer;
  color: var(--smw-text-primary);
  font: var(--smw-font-section-title);
}

summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.cache-storage[open] > summary::after { content: '▾'; }
summary small {
  display: block;
  margin-top: 3px;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

.cache-storage-body {
  display: grid;
  gap: 10px;
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--smw-border);
  border-radius: 9px;
  background: var(--smw-bg-input);
}

.cache-overview {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--smw-text-body);
  font: var(--smw-font-caption);
}

.cache-overview strong {
  font-weight: var(--smw-font-weight-semibold);
}

.cache-file-count {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
