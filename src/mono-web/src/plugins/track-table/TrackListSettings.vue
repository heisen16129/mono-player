<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import { usePlayerStore } from '../../stores/player';
import GeneralTrackListSettings from './components/GeneralTrackListSettings.vue';

const player = usePlayerStore();
const numbers = usePluginContext()['mono.track-table'].numbers;
async function setShowTrackNumbers(enabled: boolean) {
  try { await numbers.set(enabled); }
  catch (error) { player.error = error instanceof Error ? error.message : String(error); }
}
async function setCoverSource(source: 'thumbnail' | 'original') {
  try { await numbers.setCoverSource(source); }
  catch (error) { player.error = error instanceof Error ? error.message : String(error); }
}
const locale = computed(() => readSetting('locale'));
</script>

<template>
    <GeneralTrackListSettings
      :locale="locale"
      :show-track-numbers="numbers.show.value"
      :cover-source="numbers.coverSource.value"
      @set-show-track-numbers="setShowTrackNumbers"
      @set-cover-source="setCoverSource"
    />

</template>
