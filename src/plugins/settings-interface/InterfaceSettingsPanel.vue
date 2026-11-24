<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { SlotOutlet } from '../ui-renderer/renderer';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import GeneralTrackListSettings from './components/GeneralTrackListSettings.vue';

const player = usePlayerStore();
const locale = computed(() => player.settings.locale);
</script>

<template>
  <section class="settings-section">
    <h2>{{ settingsText('interface') }}</h2>
    <GeneralTrackListSettings
      :enable-track-cover-edit="player.settings.enableTrackCoverEdit"
      :enable-track-duration-refresh="player.settings.enableTrackDurationRefresh"
      :enable-track-metadata-edit="player.settings.enableTrackMetadataEdit"
      :locale="locale"
      :show-track-covers="player.settings.showTrackCovers"
      :show-track-numbers="player.settings.showTrackNumbers"
      @set-enable-track-cover-edit="player.setEnableTrackCoverEdit"
      @set-enable-track-duration-refresh="player.setEnableTrackDurationRefresh"
      @set-enable-track-metadata-edit="player.setEnableTrackMetadataEdit"
      @set-show-track-covers="player.setShowTrackCovers"
      @set-show-track-numbers="player.setShowTrackNumbers"
    />

    <SlotOutlet name="settings.interface.extensions" />
  </section>
</template>

<style scoped>
.settings-section {
  display: grid;
  gap: 12px;
}
</style>
