<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { SlotOutlet } from '../ui-slots/renderer';
import { computed } from 'vue';
import { t } from '../ui-language/i18n';

const locale = computed(() => readSetting('locale'));
</script>

<template>
  <section class="settings-section">
    <h2>{{ t(locale, 'playback') }}</h2>

    <SlotOutlet name="settings.playback.extensions" />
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
