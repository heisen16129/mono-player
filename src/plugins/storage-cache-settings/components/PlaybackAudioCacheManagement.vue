<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import PlaybackAudioCacheClearAction from './PlaybackAudioCacheClearAction.vue';
import PlaybackAudioCacheSizeField from './PlaybackAudioCacheSizeField.vue';

defineProps<{
  audioCacheMaxMb: number;
  cacheUsedLabel: string;
  clearAudioCache: () => void;
  locale: import('../../ui-language/types/locale').Locale;
  setAudioCacheMaxMb: (value: number) => void;
}>();
</script>

<template>
  <div class="setting-group">
    <p>{{ settingsText('cache.management') }}</p>
    <div class="cache-management-row">
      <PlaybackAudioCacheSizeField
        :label="settingsText('max.mb')"
        :value="audioCacheMaxMb"
        @change="setAudioCacheMaxMb"
      />
      <PlaybackAudioCacheClearAction
        :label="settingsText('clear.cache')"
        @clear="clearAudioCache"
      />
    </div>
    <small class="cache-cleanup-message">
      {{ settingsText('used') }} {{ cacheUsedLabel }} / {{ audioCacheMaxMb }} MB
    </small>
  </div>
</template>

<style scoped>
.setting-group {
  display: grid;
  gap: 8px;
}

.setting-group p {
  margin: 0;
  color: var(--smw-text-body);
  font: var(--smw-font-section-title);
}

.cache-management-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  align-items: end;
}

.cache-cleanup-message {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
