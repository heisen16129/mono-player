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
            <input type="checkbox" role="switch" :checked="showTrackNumbers" @change="emit('setShowTrackNumbers', checked($event))" />
            {{ settingsText('show.numbers') }}
          </label>
          <SlotOutlet name="track-table.column.settings" />
        </div>
        <template v-if="readSetting('showTrackCovers')">
          <p>{{ settingsText('track.cover.source') }}</p>
          <div class="settings-segments" role="group" :aria-label="settingsText('track.cover.source')">
            <button v-for="source in (['thumbnail', 'original'] as const)" :key="source"
              type="button" :aria-pressed="coverSource === source"
              @click="coverSource !== source && emit('setCoverSource', source)">
              {{ settingsText('track.cover.' + source) }}
            </button>
          </div>
        </template>
      </div>

      <div class="setting-group">
        <p>{{ settingsText('track.context.menu') }}</p>
        <div class="option-list">
          <SlotOutlet name="track-table.menu.settings" />
        </div>
      </div>
    </div>
  </details>
</template>

<style scoped>
.track-list-body, .setting-group { display: grid; gap: 9px; }
.setting-group > p { margin: 0; }
</style>
