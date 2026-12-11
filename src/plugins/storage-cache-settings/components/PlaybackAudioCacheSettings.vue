<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { computed } from 'vue';
import { readSetting, saveSetting } from '../../../plugin-host/ui/featureSettings';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { useAudioCacheSettings, type CachePanelState, type CacheRemote } from '../composables/useAudioCacheSettings';
import PlaybackAudioCacheManagement from './PlaybackAudioCacheManagement.vue';
import CacheDirectoryBreakdown from './CacheDirectoryBreakdown.vue';
import { SlotOutlet, useSlotAvailable } from '../../ui-slots/renderer';

const props = defineProps<{ remote: CacheRemote; state: CachePanelState }>();
const locale = computed(() => readSetting('locale'));
const hasStorageExtensions = useSlotAvailable('settings.storage.extensions');
const { notify } = useNotifications();
const {
  cacheUsedLabel, cacheStatus, cachePending, cacheError, cacheSnapshot, clearAudioCache,
} = useAudioCacheSettings(props.remote, props.state, notify);
</script>

<template>
  <details class="cache-storage" open>
    <summary>
      <span>{{ settingsText('storage.cache') }}</span>
      <small>{{ settingsText(hasStorageExtensions ? 'download.location.and.cache.usage' : 'cache.usage') }}</small>
    </summary>
    <div class="cache-storage-body">
      <SlotOutlet name="settings.storage.extensions" />

      <div class="cache-overview">
        <strong>{{ settingsText('cache.usage') }}</strong>
        <strong>{{ settingsText('used') }} {{ cacheUsedLabel }}</strong>
      </div>
      <small v-if="cacheSnapshot" class="cache-file-count">{{ cacheStatus.files }} {{ settingsText('cached.files') }}</small>
      <small v-else-if="cachePending" class="cache-file-count" role="status">{{ settingsText('loading') }}</small>
      <small v-else-if="cacheError" class="cache-file-count" role="alert">{{ cacheError }}</small>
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
