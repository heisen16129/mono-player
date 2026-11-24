<script setup lang="ts">
import { ref } from 'vue';
import PlayerDock from './PlayerDock.vue';
import type { PlayerDockListeners, PlayerDockProps } from '../../types/playerDock';
import type { PlayerDockController } from '../../types/playerDockController';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';
import { usePresentation } from './usePresentation';
import { provideArtworkResources } from '../../composables/useArtworkResource';
import type { ArtworkResources } from '../../services/artworkResources';


const dockRef = ref<{ getController: () => PlayerDockController } | null>(null);

const surface = defineProps<{
  presentation: PlaybackBarPresentation;
  artworkResources: ArtworkResources;
  listeners: PlayerDockListeners;
  props: PlayerDockProps;
}>();
provideArtworkResources(surface.artworkResources);
const snapshot = usePresentation(() => surface.presentation);

defineExpose({ getController: () => {
  const controller = dockRef.value?.getController();
  return controller ?? null;
} });
</script>

<template>
  <PlayerDock
    ref="dockRef"
    :class="{ 'lyrics-auto-hidden': snapshot.hidden }"
    v-bind="{ ...props, ...listeners }"
    @mouseenter="presentation.hover()"
    @mouseleave="presentation.leave()"
  />
</template>
