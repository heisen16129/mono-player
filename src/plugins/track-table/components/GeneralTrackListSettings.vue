<script setup lang="ts">
import { SlotOutlet } from '../../ui-slots/renderer';
import { settingsText } from '../../ui-language/settingsText';
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import { readSetting } from '../../../plugin-host/ui/featureSettings';

defineProps<{
  locale: Locale;
  showTrackNumbers: boolean;
  coverSource: 'thumbnail' | 'original';
}>();

const emit = defineEmits<{
  setShowTrackNumbers: [enabled: boolean];
  setCoverSource: [source: 'thumbnail' | 'original'];
}>();

function checked(event: Event) {
  return (event.target as HTMLInputElement).checked;
}
</script>

<template>
  <details class="track-list-settings" open>
    <summary>{{ settingsText('track.list') }}</summary>
    <div class="track-list-body">
      <div class="setting-group">
        <p>{{ t(locale, 'songListHiddenColumns') }}</p>
        <div class="option-list">
          <label class="option-row">
            <input type="checkbox" :checked="showTrackNumbers" @change="emit('setShowTrackNumbers', checked($event))" />
            {{ settingsText('show.numbers') }}
          </label>
          <SlotOutlet name="track-table.column.settings" />
        </div>
        <template v-if="readSetting('showTrackCovers')">
          <p>{{ settingsText('track.cover.source') }}</p>
          <div class="cover-source" role="group" :aria-label="settingsText('track.cover.source')">
            <button v-for="source in (['thumbnail', 'original'] as const)" :key="source"
              type="button" data-mono-button="standard" :aria-pressed="coverSource === source"
              @click="coverSource !== source && emit('setCoverSource', source)">
              {{ settingsText('track.cover.' + source) }}
            </button>
          </div>
        </template>
      </div>

      <div class="setting-group">
        <p>{{ settingsText('track.context.menu') }}</p>
        <div class="option-list track-edit-options">
          <SlotOutlet name="track-table.menu.settings" />
        </div>
      </div>
    </div>
  </details>
</template>

<style scoped>
.cover-source {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.cover-source button {
  min-height: 36px;
  padding: 6px 8px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  color: var(--smw-text-primary);
  background: var(--smw-bg-input);
  font: var(--smw-font-control);
  cursor: pointer;
}

.cover-source button[aria-pressed='true'] {
  border-color: var(--smw-button-primary);
  background: var(--smw-bg-selected);
}

.track-list-settings {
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
.track-list-settings[open] > summary::after { content: '▾'; }

.track-list-body {
  display: grid;
  gap: 16px;
  margin-top: 14px;
}

.setting-group .option-list.track-edit-options {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.setting-group .track-edit-options :deep(.option-row:has(input[type='checkbox'])) {
  grid-column: auto;
  gap: 4px;
  padding: 8px 6px;
  white-space: nowrap;
}

.setting-group .track-edit-options :deep(.option-row:has(input[type='checkbox'])):last-child:nth-child(odd) {
  grid-column: auto;
}

.setting-group {
  display: grid;
  gap: 8px;
}

.setting-group p {
  margin: 0;
  color: var(--smw-text-body);
  font: var(--smw-font-section-title);
}

.option-list {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 44px;
}

.option-row {
  display: inline-flex;
  gap: 9px;
  align-items: center;
  min-height: 20px;
  color: var(--smw-text-body);
  font: var(--smw-font-control);
}

.option-row input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--smw-button-primary);
}
</style>
