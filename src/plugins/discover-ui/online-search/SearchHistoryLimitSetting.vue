<script setup lang="ts">
import { usePlayerStore } from '../../../stores/player';
import { t } from '../../ui-language/i18n';

const player = usePlayerStore();
const options = [5, 10, 15, 20, 25];
</script>

<template>
  <details class="history-settings" open>
    <summary>{{ t(player.settings.locale, 'maxHistory') }}</summary>
    <div class="inline-options history-options">
      <label v-for="option in options" :key="option" class="option-row">
        <input
          type="radio"
          name="search-history-limit"
          :value="option"
          :checked="player.settings.searchHistoryLimit === option"
          @change="player.setSearchHistoryLimit(option)"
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
  font-weight: 650;
  cursor: pointer;
  margin: 0;
  color: var(--smw-text-body);
  font-size: 13px;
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
  font-size: 14px;
  line-height: 1.2;
}

.option-row input[type="radio"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--smw-button-primary);
}
</style>
