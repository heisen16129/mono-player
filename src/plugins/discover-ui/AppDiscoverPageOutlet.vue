<script setup lang="ts">
import { usePlaybackState } from '../playback/useState';
import { usePlaybackClock } from '../playback/useClock';
import { usePlayerStore } from '../../stores/player';
import DiscoverMusicPage from './DiscoverMusicPage.vue';
import type { DiscoverMusicPageListeners } from './types/pageEvents';
import type { AppDiscoverSearchService } from './types/onlineSearch';
import type { DiscoverMusicPageProps } from './types/discoverMusicPage';
import { computed, onScopeDispose, shallowRef, watch } from 'vue';

const props = defineProps<{ search: AppDiscoverSearchService }>();


const player = usePlayerStore();
const playback = usePlaybackState();
const { isAudioPlaying } = usePlaybackClock();
const snapshot = shallowRef(props.search.getSnapshot());
const generation = shallowRef(0);
let active = true;
const stop = watch(() => props.search, (service, _previous, cleanup) => {
  generation.value++; snapshot.value = service.getSnapshot();
  cleanup(service.subscribe(() => {
    const next = service.getSnapshot();
    if (next.revision !== snapshot.value.revision) generation.value++;
    snapshot.value = next;
  }));
}, { immediate: true, flush: 'sync' });
onScopeDispose(() => { active = false; stop(); });
const viewProps = computed<DiscoverMusicPageProps>(() => ({ activePlaybackTrack: playback.activeTrack.value,
  activeTrackKey: playback.onlineActiveTrackKey.value, favoriteTrackIds: player.favoriteTrackIds,
  isPlaying: isAudioPlaying.value, resolvingTrackKey: playback.onlinePreparingTrackKey.value,
  searchError: snapshot.value.error }));
const discoverMusicPageListeners = computed<DiscoverMusicPageListeners>(() => {
  const service = props.search, epoch = generation.value;
  const current = () => active && props.search === service && epoch === generation.value;
  const deliver: DiscoverMusicPageListeners['onSearchUpdated'] = value => {
    if (current()) service.update(value);
  };
  return {
  onSearchReady: deliver,
  onSearchStarted: () => { if (current()) { service.setError(null); } },
  onSearchUpdated: deliver,
  };
});
</script>

<template>
  <DiscoverMusicPage
    :key="generation"
    v-bind="{ ...viewProps, ...discoverMusicPageListeners }"
  />
</template>


