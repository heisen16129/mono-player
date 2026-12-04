<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import PrioritySettings from './components/PrioritySettings.vue';
import LyricsRendererSetting from './components/LyricsRendererSetting.vue';
import { SlotOutlet } from '../ui-slots/renderer';

const player = usePlayerStore();
const locale = computed(() => player.settings.locale);

</script>

<template>
  <section class="settings-section">
    <h2>{{ t(locale, 'lyrics') }}</h2>
    <LyricsRendererSetting />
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
