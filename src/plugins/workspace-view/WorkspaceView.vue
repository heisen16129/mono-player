<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed, ref, shallowRef, toRef } from 'vue';
import { t } from '../ui-language/i18n';
import { useWorkspaceCollectionDisplay } from './composables/useWorkspaceCollectionDisplay';
import { usePlayerStore } from '../../stores/player';
import type { WorkspaceTrackListProps, WorkspaceViewProps } from './types/workspace';
import CollectionHero from './components/CollectionHero.vue';
import WorkspaceSearchToolbar from './components/WorkspaceSearchToolbar.vue';
import WorkspaceTrackList from './components/WorkspaceTrackList.vue';
import { usePluginContext } from '../remote-client/vue';
import { useArtworkResources } from '../../composables/useArtworkResource';
import ReplacementOutlet from '../ui-slots/ReplacementOutlet';
import { useTrackTableActions } from '../track-table/composables/useTrackTableActions';
import type { QueueOrigin } from '../../../packages/plugin-contracts/src/playback';
import { useNavigationState } from '../navigation/useState';

import type { TrackTableController } from '../track-table/types/trackTable';

const props = defineProps<WorkspaceViewProps>();


const trackListRef = ref<TrackTableController | null>(null);
const replacementList = shallowRef<Partial<TrackTableController> | null>(null);
function bindReplacementList(view: unknown) {
  replacementList.value = view as Partial<TrackTableController> | null;
}
const pages = usePluginContext()['mono.pages'];
// Folders share the workspace UI but have their own replacement address.
const pageAddress = computed(() => props.folderCollection ? 'page.folder' : props.workspacePageKey);
const listAddress = computed(() => pageAddress.value ? pageAddress.value + '#track-list' : undefined);
const player = usePlayerStore();
const { activeFolderPath } = useNavigationState();
const queueOrigin = computed<QueueOrigin>(() => {
  const query = props.modelValue;
  if (props.activePlaylistId) return { type: 'playlist', id: props.activePlaylistId, query };
  if (props.activeCollection === 'favorites') return { type: 'favorites', query };
  if (props.folderCollection && activeFolderPath.value) return { type: 'folder', path: activeFolderPath.value, query };
  const type = props.libraryFilter === 'recentPlayed' ? 'recent' : props.libraryFilter === 'recentAdded' ? 'latest' : 'all';
  return { type, query };
});

const locale = computed(() => readSetting('locale'));
const activePlaylistCover = computed(() => {
  if (!props.isPlaylistView || !props.activePlaylistId) return null;
  return props.playlistCover ?? null;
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
  queueOrigin: queueOrigin.value,
  tracks: props.tracks,
}));


const artwork = useArtworkResources();
async function acquireTrackArtwork(track: WorkspaceTrackListProps['tracks'][number], signal: AbortSignal) {
  const source = track.associatedArtwork || track.artwork;
  return source && artwork ? artwork.acquire(source, track.coverVersion, track.id, false, signal) : null;
}
const defaultPlayback = useTrackTableActions(() => props.tracks, () => {}, () => queueOrigin.value);
const replacementBindings = computed(() => ({
  ...workspaceTrackListProps.value,
  query: props.modelValue,
  'onUpdate:query': (value: string) => { player.query = value; },
  playTrack: defaultPlayback.playTrack,
  acquireTrackArtwork,
}));
const listController: TrackTableController = {
  getActionState() {
    return trackListRef.value?.getActionState()
      ?? replacementList.value?.getActionState?.()
      ?? { canPlayAll: defaultPlayback.getActionState().canPlayAll, canLocateCurrentTrack: false };
  },
  async playAll() {
    if (trackListRef.value) return trackListRef.value.playAll();
    if (replacementList.value?.playAll) return replacementList.value.playAll();
    return defaultPlayback.playAll();
  },
  async locateCurrentTrack() {
    if (trackListRef.value) return trackListRef.value.locateCurrentTrack();
    await replacementList.value?.locateCurrentTrack?.();
  },
};
const actionState = computed(() => listController.getActionState());
</script>

<template>
  <ReplacementOutlet :pages="pages" :address="pageAddress" :bindings="replacementBindings" surface-class="replacement">
  <section class="workspace content-page" :class="{ 'favorites-workspace': isWideCollection }">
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
      :controller="listController"
      @locate="listController.locateCurrentTrack()"
    />

    <ReplacementOutlet :pages="pages" :address="listAddress" :bindings="replacementBindings"
      surface-class="list-replacement" :view-ref="bindReplacementList">
      <WorkspaceTrackList ref="trackListRef" v-bind="workspaceTrackListProps" />
    </ReplacementOutlet>
  </section>
  </ReplacementOutlet>
</template>

<style scoped>
@import './components/workspaceDetail.css';
.replacement { position:relative; height:100%; min-height:0; min-width:0; overflow:hidden; }
.list-replacement { flex:1 1 0; min-height:0; min-width:0; overflow:hidden; }
</style>
