<script setup lang="ts">
import { usePluginContext } from '../remote-client/vue';
import type {} from '../lyrics-page-ui';
import type { Locale } from '../ui-language/types/locale';
import type { Track } from '../../types/music';
import { useArtworkResource } from '../../composables/useArtworkResource';
import CoverButton from './components/NowPlayingCoverButton.vue';
import { decodeArtwork } from './services/decodeArtwork';
const props = defineProps<{ activeTrack: Track | null; locale: Locale; lyricsOpen: boolean }>();
const ctx = usePluginContext();
const artwork = useArtworkResource(() => props.activeTrack?.associatedArtwork ?? props.activeTrack?.artwork,
  () => props.activeTrack?.coverVersion, () => props.activeTrack?.id, () => true, () => false, decodeArtwork);
</script>
<template>
  <CoverButton :cover-url="artwork.url.value" :locale="locale" :lyrics-open="lyricsOpen" @cover-error="artwork.fail" @open-lyrics="ctx.get('mono.lyrics-page-ui.presentation')?.toggle()" />
</template>
