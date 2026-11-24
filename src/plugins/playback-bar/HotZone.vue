<script setup lang="ts">
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';
import LyricsDockHotZone from './LyricsDockHotZone.vue';
import { usePresentation } from './usePresentation';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ presentation: PlaybackBarPresentation }>();
const snapshot = usePresentation(() => props.presentation);
</script>

<template>
  <LyricsDockHotZone v-if="snapshot.showHotZone" @hover="presentation.hover()" />
</template>
