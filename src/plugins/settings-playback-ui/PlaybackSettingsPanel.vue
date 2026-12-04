<script setup lang="ts">
import { SlotOutlet } from '../ui-slots/renderer';
import { computed } from 'vue';
import { t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import PlaybackAudioCacheSettings from './components/PlaybackAudioCacheSettings.vue';

const player = usePlayerStore();
const locale = computed(() => player.settings.locale);
</script>

<template>
  <section class="settings-section">
    <h2>{{ t(locale, 'playback') }}</h2>

    <SlotOutlet name="settings.playback.behavior" />
    <SlotOutlet name="settings.playback.effects" />

    <PlaybackAudioCacheSettings
      :download-dir="player.settings.downloadDir"
      :set-download-dir="player.setDownloadDir"
      :audio-cache-dir="player.settings.audioCacheDir"
      :audio-cache-max-mb="player.settings.audioCacheMaxMb"
      :locale="locale"
      :set-audio-cache-dir="player.setAudioCacheDir"
      :set-audio-cache-max-mb="player.setAudioCacheMaxMb"
    />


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
