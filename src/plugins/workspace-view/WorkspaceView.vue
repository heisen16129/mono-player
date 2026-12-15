<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed, onErrorCaptured, onScopeDispose, ref, toRef } from 'vue';
import { t } from '../ui-language/i18n';
import { useWorkspaceCollectionDisplay } from './composables/useWorkspaceCollectionDisplay';
import { usePlayerStore } from '../../stores/player';
import type { WorkspaceTrackListProps, WorkspaceViewProps } from './types/workspace';
import CollectionHero from './components/CollectionHero.vue';
import WorkspaceSearchToolbar from './components/WorkspaceSearchToolbar.vue';
import WorkspaceTrackList from './components/WorkspaceTrackList.vue';
import { usePluginContext } from '../remote-client/vue';

import type { TrackTableController } from '../track-table/types/trackTable';

const props = defineProps<WorkspaceViewProps>();


const trackListRef = ref<TrackTableController | null>(null);
const pages = usePluginContext()['mono.pages'];
const pageRevision = ref(0);
onScopeDispose(pages.subscribe(() => { pageRevision.value++; }));
const activeLayout = computed(() => {
  void pageRevision.value;
  return pages.resolveTrackReplacement(props.workspacePageKey, props.allowTrackLayout);
});
function restoreLayout(error: unknown) {
  const entry = activeLayout.value;
  if (!entry) return;
  console.error('Track page layout failed; falling back to the list', error);
  pages.rejectTrackReplacement(entry);
  return false;
}
onErrorCaptured(restoreLayout);
const player = usePlayerStore();

const locale = computed(() => readSetting('locale'));
const activePlaylistCover = computed(() => {
  if (!props.isPlaylistView || !props.activePlaylistId) return null;
  return player.playlists.find((playlist) => playlist.id === props.activePlaylistId)?.cover ?? null;
});
const {
  collectionDate,
  collectionEmptyText,
  collectionHeroId,
  collectionSubtitle,
  collectionTitle,
  isWideCollection,
} = useWorkspaceCollectionDisplay({
  activeCollection: toRef(props, 'activeCollection'),
  isPlaylistView: toRef(props, 'isPlaylistView'),
  libraryFilter: toRef(props, 'libraryFilter'),
  libraryMeta: toRef(props, 'libraryMeta'),
  libraryTitle: toRef(props, 'libraryTitle'),
  locale,
});

const workspaceTrackListProps = computed<WorkspaceTrackListProps>(() => ({
  activeTrack: props.activeTrack,
  emptyMessage: collectionEmptyText.value,
  error: props.error,
  favoriteTrackIds: props.favoriteTrackIds,
  isPlaying: props.isPlaying,
  isWideCollection: isWideCollection.value,
  preparingTrackId: props.preparingTrackId ?? null,
  tracks: props.tracks,
}));


const actionState = computed(() => trackListRef.value?.getActionState?.() ?? { canPlayAll: false, canLocateCurrentTrack: false });
</script>

<template>
  <section v-if="activeLayout" class="replacement">
    <component :is="activeLayout.component" :key="activeLayout.id"
      v-bind="workspaceTrackListProps" :query="modelValue"
      @update:query="player.query = $event" @failed="restoreLayout" />
  </section>
  <section v-else class="workspace content-page" :class="{ 'favorites-workspace': isWideCollection }">
    <WorkspaceSearchToolbar
      :model-value="modelValue"
      :live="activeCollection === 'all' && !isPlaylistView"
      :placeholder="t(readSetting('locale'), 'searchPlaceholder')"
      @update:model-value="player.query = $event"
    />

    <CollectionHero
      :id="collectionHeroId"
      :cover-entry="coverEntry ?? 'default'"
      :playlist-id="activePlaylistId"
      :page-key="workspacePageKey"
      :cover-url="activePlaylistCover"
      :tracks="tracks"
      :title="collectionTitle"
      :subtitle="collectionSubtitle"
      :date="collectionDate"
      :play-label="t(readSetting('locale'), 'playAll')"
      :locate-label="t(readSetting('locale'), 'locateCurrentTrack')"
      :can-play="actionState.canPlayAll"
      :can-locate="actionState.canLocateCurrentTrack"
      :controller="trackListRef"
      @locate="trackListRef?.locateCurrentTrack()"
    />

    <WorkspaceTrackList ref="trackListRef" v-bind="workspaceTrackListProps" />
  </section>
</template>

<style scoped>
@import './components/workspaceDetail.css';
.replacement { position:relative; height:100%; min-height:0; min-width:0; overflow:hidden; }
</style>
