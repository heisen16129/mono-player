<script setup lang="ts">
import { readSetting, saveSetting } from '../../plugin-host/ui/featureSettings';
import { settingsText } from '../ui-language/settingsText';
import { SlotOutlet } from '../ui-slots/renderer';
import { computed } from 'vue';
import GeneralBehaviorSettings from './components/GeneralBehaviorSettings.vue';

const locale = computed(() => readSetting('locale'));

</script>

<template>
  <section class="settings-section">
    <h2>{{ settingsText('general') }}</h2>

    <GeneralBehaviorSettings
      :close-action="readSetting('closeAction')"
      :locale="locale"
      @set-close-action="value => saveSetting('closeAction', value)"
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
  font: var(--smw-font-section-title);
}

</style>
