<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { SlotOutlet } from '../ui-renderer/renderer';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import GeneralBehaviorSettings from './components/GeneralBehaviorSettings.vue';

const player = usePlayerStore();
const locale = computed(() => player.settings.locale);

</script>

<template>
  <section class="settings-section">
    <h2>{{ settingsText('general') }}</h2>

    <GeneralBehaviorSettings
      :close-action="player.settings.closeAction"
      :locale="locale"
      :search-history-limit="player.settings.searchHistoryLimit"
      @set-close-action="player.setCloseAction"
      @set-search-history-limit="player.setSearchHistoryLimit"
    />

    <SlotOutlet name="settings.general.extensions" />
  </section>
</template>

<style scoped>
.settings-section {
  display: grid;
  gap: 12px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--smw-border);
}

.settings-section h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 720;
}

</style>
