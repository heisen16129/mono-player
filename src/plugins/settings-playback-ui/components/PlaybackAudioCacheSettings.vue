<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { onMounted } from 'vue';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { getErrorMessage } from '../../../utils/error';
import { useAudioCacheSettings } from '../composables/useAudioCacheSettings';
import PlaybackAudioCacheDirectorySetting from './PlaybackAudioCacheDirectorySetting.vue';
import PlaybackAudioCacheManagement from './PlaybackAudioCacheManagement.vue';
import CacheDirectoryBreakdown from './CacheDirectoryBreakdown.vue';
import GeneralDownloadDirectorySetting from './GeneralDownloadDirectorySetting.vue';

const props = defineProps<{
  audioCacheDir: string;
  audioCacheMaxMb: number;
  downloadDir: string;
  setDownloadDir: (downloadDir: string) => void;
  locale: import('../../ui-language/types/locale').Locale;
  setAudioCacheDir: (cacheDir: string) => void;
  setAudioCacheMaxMb: (value: number) => void;
}>();

const { notify } = useNotifications();
const {
  cacheUsedLabel,
  cacheStatus,
  chooseAudioCacheDir,
  useDefaultCacheDir,
  useSystemTempCacheDir,
  clearAudioCache: clearCache,
  refreshCacheStatus,
} = useAudioCacheSettings({
  setAudioCacheDir: props.setAudioCacheDir,
  notify,
});

async function clearAudioCache() {
  try { await clearCache(); } catch (error) { notify(getErrorMessage(error), 'error'); }
}

onMounted(() => {
  void refreshCacheStatus();
});
</script>

<template>
  <details class="cache-storage" open>
    <summary>
      <span>{{ settingsText('storage.cache') }}</span>
      <small>{{ settingsText('download.location.and.cache.usage') }}</small>
    </summary>
    <div class="cache-storage-body">
  <GeneralDownloadDirectorySetting
    :download-dir="downloadDir"
    :locale="locale"
    :set-download-dir="setDownloadDir"
  />

      <div class="cache-overview">
        <strong>{{ settingsText('cache.directory') }}</strong>
        <strong>{{ settingsText('used') }} {{ cacheUsedLabel }}</strong>
      </div>
      <small class="cache-file-count">{{ cacheStatus.files }} {{ settingsText('cached.files') }}</small>
  <PlaybackAudioCacheDirectorySetting
    :audio-cache-dir="audioCacheDir"
    :choose-audio-cache-dir="chooseAudioCacheDir"
    :use-default-cache-dir="useDefaultCacheDir"
    :use-system-temp-cache-dir="useSystemTempCacheDir"
    :locale="locale"
    :set-audio-cache-dir="setAudioCacheDir"
  />


  <CacheDirectoryBreakdown :directories="cacheStatus.directories" :locale="locale" />

  <PlaybackAudioCacheManagement
    :audio-cache-max-mb="audioCacheMaxMb"
    :cache-used-label="cacheUsedLabel"
    :clear-audio-cache="clearAudioCache"
    :locale="locale"
    :set-audio-cache-max-mb="setAudioCacheMaxMb"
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
