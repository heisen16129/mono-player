<script setup lang="ts">
import DiscoverMusicPage from './DiscoverMusicPage.vue';
import type { AppDiscoverPageOutletEmits, AppDiscoverPageOutletProps, DiscoverMusicPageListeners } from '../../types/appPageOutlet';
import type { AppDiscoverSearchService } from '../../types/onlineSearch';
import type { DiscoverMusicPageProps } from '../../types/discoverMusicPage';
import { computed, onScopeDispose, shallowRef, watch } from 'vue';

const props = defineProps<AppDiscoverPageOutletProps & { search: AppDiscoverSearchService }>();

const emit = defineEmits<AppDiscoverPageOutletEmits>();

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
const viewProps = computed<DiscoverMusicPageProps>(() => ({ activePlaybackTrack: props.activePlaybackTrack,
  activeTrackKey: props.activeTrackKey, downloadedTrackKeys: props.downloadedTrackKeys, favoriteTrackIds: props.favoriteTrackIds,
  isPlaying: props.isPlaying, pendingDownloadTrackKeys: props.pendingDownloadTrackKeys, resolvingTrackKey: props.resolvingTrackKey,
  searchError: snapshot.value.error }));
const discoverMusicPageListeners = computed<DiscoverMusicPageListeners>(() => {
  const service = props.search, epoch = generation.value;
  const current = () => active && props.search === service && epoch === generation.value;
  const deliver: DiscoverMusicPageListeners['onSearchUpdated'] = value => {
    if (current()) service.update(value);
  };
  return {
  onBackLocal: () => emit('backLocal'),
  onDownloadTrack: (...args) => emit('downloadTrack', ...args),
  onNotify: (...args) => emit('notify', ...args),
  onOpenTrackMenu: (...args) => emit('openTrackMenu', ...args),
  onPlayTrack: (...args) => emit('playTrack', ...args),
  onSearchReady: deliver,
  onSearchStarted: () => { if (current()) { service.setError(null); emit('searchStarted'); } },
  onSearchUpdated: deliver,
  onToggleFavorite: (...args) => emit('toggleFavorite', ...args),
  };
});
</script>

<template>
  <DiscoverMusicPage
    :key="generation"
    v-bind="{ ...viewProps, ...discoverMusicPageListeners }"
  />
</template>


