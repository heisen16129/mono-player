<script setup lang="ts">
import { settingsText } from '../../../ui-language/settingsText';
import PlaybackTransitionOptionRow from './PlaybackTransitionOptionRow.vue';

defineProps<{
  crossfadePlayback: boolean;
  fadePlayback: boolean;
  locale: import('../../../ui-language/types/locale').Locale;
  seamlessPlayback: boolean;
}>();

const emit = defineEmits<{
  setCrossfadePlayback: [value: boolean];
  setFadePlayback: [value: boolean];
  setSeamlessPlayback: [value: boolean];
}>();
</script>

<template>
  <div class="setting-group">
    <p>{{ settingsText('transitions') }}</p>
    <div class="option-list transition-options">
      <PlaybackTransitionOptionRow
        :checked="seamlessPlayback"
        :label="settingsText('seamless.playback')"
        @change="emit('setSeamlessPlayback', $event)"
      />
      <PlaybackTransitionOptionRow
        :checked="fadePlayback"
        :label="settingsText('fade.in.out')"
        @change="emit('setFadePlayback', $event)"
      />
      <PlaybackTransitionOptionRow
        :checked="crossfadePlayback"
        :label="settingsText('crossfade.between.tracks')"
        @change="emit('setCrossfadePlayback', $event)"
      />
    </div>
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

.option-list {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 44px;
}

.setting-group .option-list.transition-options:has(input[type='checkbox']) {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.setting-group .transition-options :deep(.option-row:has(input[type='checkbox'])) {
  gap: 4px;
  padding: 8px 6px;
}

.setting-group .transition-options :deep(.option-row:has(input[type='checkbox']):last-child:nth-child(odd)) {
  grid-column: auto;
}

</style>
