<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import type {PlaybackCacheStatus} from '../../../../packages/plugin-contracts/src/playback';

defineProps<{ directories: PlaybackCacheStatus['directories']; locale: import('../../ui-language/types/locale').Locale }>();

const labels: Record<string, string> = {
  "online-audio-cache": "cache.online.audio",
  "plugin-lyrics": "cache.lyrics",
  "plugin-covers": "cache.online.artwork",
  "cover-thumbnails": "cache.thumbnails",
  "plugin-wasm": "cache.plugin.binaries",
  ".": "cache.other"
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
</script>

<template>
  <div class="cache-directories">
    <div v-for="directory in directories.filter(entry => entry.name !== 'cover-originals')" :key="directory.path" class="cache-directory">
      <div class="directory-heading">
        <span>{{ labels[directory.name] ? settingsText(labels[directory.name]) : directory.name }}</span>
        <strong>{{ formatBytes(directory.bytes) }}</strong>
      </div>
      <p :title="directory.path">{{ directory.path }}</p>
    </div>
  </div>
</template>

<style scoped>
.cache-directories {
  display: grid;
  min-width: 0;
  gap: 12px;
}

.directory-heading {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  color: var(--smw-text-body);
  font: var(--smw-font-caption);
}

.directory-heading strong {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.cache-directory p {
  margin: 3px 0 0;
  overflow-wrap: anywhere;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
