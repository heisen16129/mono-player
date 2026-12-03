<script setup lang="ts">
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import GeneralTrackListSettings from './components/GeneralTrackListSettings.vue';

const player = usePlayerStore();
const locale = computed(() => player.settings.locale);
</script>

<template>
    <GeneralTrackListSettings
      :locale="locale"
      :show-track-numbers="player.settings.showTrackNumbers"
      @set-show-track-numbers="player.setShowTrackNumbers"
    />

</template>
