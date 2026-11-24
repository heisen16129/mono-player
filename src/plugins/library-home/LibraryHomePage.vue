<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type {} from '../library-content-layout';
import { usePluginContext } from '../remote-client/vue';
const LibraryContentLayout = usePluginContext()['mono.library-content-layout'].component;
import { useSlotOutlet } from '../ui-renderer/renderer';
const ColumnSlot = useSlotOutlet();
import type { LibraryCollection, LibraryFilter } from '../../composables/useLibraryNavigation';
import type { LibraryPanelListeners, LibraryPanelProps, LocalFolderItem } from '../../types/library';
import type { Track } from '../../types/music';
import type { WorkspaceViewListeners, WorkspaceViewProps } from '../../types/workspace';

const props = defineProps<{
  openInAlbums?: boolean;
  downloadsActive?: boolean;
  activeCollection: LibraryCollection;
  activeFolderPath: string | null;
  activeLibraryFilter: LibraryFilter;
  activePlaylistId: string | null;
  activeTrack: Track | null;
  favoriteTrackIds: number[];
  isAudioPlaying: boolean;
  isOnlineSearchOpen: boolean;
  isPreparingActiveTrack: boolean;
  libraryMeta: { count: number; minutes: number; totalSeconds: number };
  libraryTitle: string;
  localFolderTrackCount: number;
  localFolders: LocalFolderItem[];
  playerError: string | null;
  playerQuery: string;
  recentAddedTrackCount: number;
  showDownloads: boolean;
  visibleTracks: Track[];
}>();

const emit = defineEmits<{
  chooseFolder: [];
  openArtistFromTrack: [artistName: string];
  openLocalFolderFromPanel: [path: string];
  openRecentAddedFromPanel: [];
  openRecentPlayedFromPanel: [];
  openDownloads: [];
  openArtists: [];
  openScanDialog: [];
  openTrackContextMenu: [track: Track, x: number, y: number];
  playFavoriteTracks: [];
  playTrack: [track: Track];
  rescanLibrary: [];
  returnToLocalLibrary: [];
  selectTrack: [track: Track];
  toggleFavoriteForTrack: [track: Track];
  updatePlayerQuery: [value: string];
}>();

const showAlbums = ref(props.openInAlbums ?? false);
watch(() => [props.activeFolderPath, props.activeLibraryFilter, props.downloadsActive], () => { showAlbums.value = false; });

const libraryPanelProps = computed<LibraryPanelProps>(() => ({
  downloadsActive: props.downloadsActive,
  activeCollection: props.activeCollection,
  activeFolderPath: props.activeFolderPath,
  activeLibraryFilter: props.activeLibraryFilter,
  activeOnlineSearch: props.isOnlineSearchOpen,
  localFolders: props.localFolders,
  recentAddedCount: props.recentAddedTrackCount,
  showDownloads: props.showDownloads,
  visibleTrackCount: props.localFolderTrackCount,
}));

const libraryPanelListeners: LibraryPanelListeners = {
  onChooseFolder: () => emit('chooseFolder'),
  onOpenAll: () => { showAlbums.value = false; emit('returnToLocalLibrary'); },
  onOpenAlbums: () => { showAlbums.value = true; },
  onOpenFolder: (path) => { showAlbums.value = false; emit('openLocalFolderFromPanel', path); },
  onOpenRecentAdded: () => { showAlbums.value = false; emit('openRecentAddedFromPanel'); },
  onOpenRecentPlayed: () => { showAlbums.value = false; emit('openRecentPlayedFromPanel'); },
  onOpenDownloads: () => emit('openDownloads'),
  onOpenArtists: () => emit('openArtists'),
  onOpenScanDialog: () => emit('openScanDialog'),
};

const workspaceViewProps = computed<WorkspaceViewProps>(() => ({
  activeCollection: props.activeCollection,
  activePlaylistId: null,
  activeTrack: props.activeTrack,
  error: props.playerError,
  favoriteTrackIds: props.favoriteTrackIds,
  isPlaying: props.isAudioPlaying,
  isPlaylistView: Boolean(props.activePlaylistId),
  libraryFilter: props.activeLibraryFilter,
  libraryMeta: props.libraryMeta,
  libraryTitle: props.libraryTitle,
  modelValue: props.playerQuery,
  preparingTrackId: props.isPreparingActiveTrack ? props.activeTrack?.id ?? null : null,
  tracks: props.visibleTracks,
}));

const workspaceViewListeners: WorkspaceViewListeners = {
  'onUpdate:modelValue': (value) => emit('updatePlayerQuery', value),
  onChangePlaylistCover: () => {},
  onOpenArtist: (artistName) => emit('openArtistFromTrack', artistName),
  onOpenTrackMenu: (track, x, y) => emit('openTrackContextMenu', track, x, y),
  onPlayFavoriteTracks: () => emit('playFavoriteTracks'),
  onPlayVisibleTracks: () => emit('playFavoriteTracks'),
  onPlayTrack: (track) => emit('playTrack', track),
  onSelectTrack: (track) => emit('selectTrack', track),
  onToggleFavorite: (track) => emit('toggleFavoriteForTrack', track),
};
</script>

<template>
  <ColumnSlot
    v-if="showAlbums && !$slots.detail"
    name="library.albums"
    :slot-props="{
      ...workspaceViewProps,
      ...workspaceViewListeners,
      onOpenLibrary: () => { showAlbums = false; },
      onOpenArtists: libraryPanelListeners.onOpenArtists,
    }"
  />
  <LibraryContentLayout v-else>
    <template #panel>
      <ColumnSlot name="library.navigation"
        :slot-props="{ ...libraryPanelProps, ...libraryPanelListeners }"
      />
    </template>
    <template #detail>
      <slot name="detail">
        <ColumnSlot name="library.content"
          :slot-props="{ ...workspaceViewProps, ...workspaceViewListeners }"
        />
      </slot>
    </template>
  </LibraryContentLayout>
</template>


