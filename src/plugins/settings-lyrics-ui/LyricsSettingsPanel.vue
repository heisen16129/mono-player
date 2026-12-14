<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { t } from '../ui-language/i18n';
import PrioritySettings from './components/PrioritySettings.vue';
import LyricsRendererSetting from './components/LyricsRendererSetting.vue';
import { SlotOutlet } from '../ui-slots/renderer';

defineProps<{ openLyricsStyle: () => void }>();
const locale = computed(() => readSetting('locale'));

</script>

<template>
  <section class="settings-section">
    <h2>{{ t(locale, 'lyrics') }}</h2>
    <LyricsRendererSetting @open="openLyricsStyle" />
    <PrioritySettings />
    <SlotOutlet name="settings.lyrics.extensions" />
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
