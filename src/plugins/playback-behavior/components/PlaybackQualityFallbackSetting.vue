<script setup lang="ts">
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { PlaybackQualityFallback } from '../../playback/types/settings';

defineProps<{
  locale: Locale;
  options: readonly { value: PlaybackQualityFallback; label: string }[];
  qualityFallback: PlaybackQualityFallback;
}>();

const emit = defineEmits<{
  setQualityFallback: [fallback: PlaybackQualityFallback];
}>();
</script>

<template>
  <div class="setting-group">
    <p>{{ t(locale, 'qualityFallback') }}</p>
    <div class="inline-options">
      <label v-for="option in options" :key="option.value" class="option-row">
        <input
          type="radio"
          name="quality-fallback"
          :checked="qualityFallback === option.value"
          @change="emit('setQualityFallback', option.value)"
        />
        {{ option.label }}
      </label>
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

.inline-options {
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

.option-row input[type="radio"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--smw-button-primary);
}
</style>
