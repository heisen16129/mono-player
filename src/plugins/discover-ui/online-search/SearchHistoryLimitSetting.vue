<script setup lang="ts">
import { readSetting, saveSetting } from '../../../plugin-host/ui/featureSettings';
import { t } from '../../ui-language/i18n';

const options = [5, 10, 15, 20, 25];
</script>

<template>
  <details class="history-settings" open>
    <summary>{{ t(readSetting('locale'), 'maxHistory') }}</summary>
    <div class="inline-options history-options">
      <label v-for="option in options" :key="option" class="option-row">
        <input
          type="radio"
          name="search-history-limit"
          :value="option"
          :checked="readSetting('searchHistoryLimit') === option"
          @change="saveSetting('searchHistoryLimit', option)"
        />{{ option }}
      </label>
    </div>
  </details>
</template>

<style scoped>
.history-settings {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-panel);
}

.history-settings summary {
  position: relative;
  padding-right: 20px;
  list-style: none;
  font: var(--smw-font-section-title);
  cursor: pointer;
  margin: 0;
  color: var(--smw-text-body);
}

summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.history-settings[open] > summary::after { content: '▾'; }

.inline-options {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 44px;
}

.history-options {
  margin-top: 14px;
  gap: 14px 52px;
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
