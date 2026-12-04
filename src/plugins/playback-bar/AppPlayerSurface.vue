<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import PlayerDock from './PlayerDock.vue';
import { usePlayerSurfaceProps } from './useSurfaceProps';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';
import { usePresentation } from './usePresentation';
import { provideArtworkResources } from '../../composables/useArtworkResource';
import type { ArtworkResources } from '../track-cover/services/artworkResources';



const surface = defineProps<{
  presentation: PlaybackBarPresentation;
  artworkResources: ArtworkResources;
}>();
provideArtworkResources(surface.artworkResources);
const props = usePlayerSurfaceProps();

const snapshot = usePresentation(() => surface.presentation);

</script>

<template>
  <PlayerDock
    :class="{ 'lyrics-auto-hidden': snapshot.hidden || (props.lyricsOpen && readSetting('lyricsDockMode') === 'hidden') }"
    v-bind="props"
  />
</template>
