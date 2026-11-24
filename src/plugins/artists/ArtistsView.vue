<script setup lang="ts">
import { computed } from 'vue';
import { songCount, t } from '../../i18n';
import { usePlayerStore } from '../../stores/player';
import type { ArtistTrackListListeners, ArtistTrackListProps } from '../../types/artists';
import type { ArtistGroup } from '../../types/library';
import type { Track } from '../../types/music';
import ArtistHero from './components/ArtistHero.vue';
import { useSlotOutlet } from '../ui-renderer/renderer';

const PanelSlot = useSlotOutlet();
import WorkspaceSearchToolbar from '../workspace/components/WorkspaceSearchToolbar.vue';
import ArtistTrackList from './components/ArtistTrackList.vue';
import type {} from '../library-content-layout';
import { usePluginContext } from '../remote-client/vue';
const LibraryContentLayout = usePluginContext()['mono.library-content-layout'].component;

const props = defineProps<{
  activeArtistName: string | null;
  activeTrack: Track | null;
  artistGroups: ArtistGroup[];
  favoriteTrackIds: number[];
  isPlaying: boolean;
  modelValue: string;
}>();

const emit = defineEmits<{
  openLibrary: [];
  openAlbums: [];
  openTrackMenu: [track: Track, x: number, y: number];
  playTrack: [track: Track];
  selectArtist: [artistName: string];
  selectTrack: [track: Track];
  toggleFavorite: [track: Track];
  'update:modelValue': [value: string];
}>();

const player = usePlayerStore();

const selectedArtist = computed(() => {
  return props.artistGroups.find((group) => group.name === props.activeArtistName) ?? props.artistGroups[0] ?? null;
});

const artistHeroTitle = computed(() => {
  return selectedArtist.value?.name || t(player.settings.locale, 'artists');
});

const artistHeroTrackCount = computed(() => {
  return songCount(player.settings.locale, selectedArtist.value?.count || 0);
});

const artistTrackListProps = computed<ArtistTrackListProps>(() => ({
  activeTrack: props.activeTrack,
  favoriteTrackIds: props.favoriteTrackIds,
  isPlaying: props.isPlaying,
  label: t(player.settings.locale, 'artistSongs'),
  tracks: selectedArtist.value?.tracks ?? null,
}));

const artistTrackListListeners: ArtistTrackListListeners = {
  onOpenTrackMenu: (...args) => emit('openTrackMenu', ...args),
  onPlayTrack: (...args) => emit('playTrack', ...args),
  onSelectTrack: (...args) => emit('selectTrack', ...args),
  onToggleFavorite: (...args) => emit('toggleFavorite', ...args),
};
</script>

<template>
  <LibraryContentLayout class="artists-view">
    <template #panel>
      <PanelSlot name="artists.navigation" :slot-props="{
        activeArtistName, artistGroups,
        onOpenLibrary: () => emit('openLibrary'),
        onOpenAlbums: () => emit('openAlbums'),
        onSelectArtist: (name: string) => emit('selectArtist', name),
      }" />
    </template>

    <template #detail>
      <section class="workspace">
        <WorkspaceSearchToolbar
          :model-value="modelValue"
          :placeholder="t(player.settings.locale, 'searchPlaceholder')"
          @update:model-value="emit('update:modelValue', $event)"
        />

        <ArtistHero :title="artistHeroTitle" :track-count-label="artistHeroTrackCount" />

        <ArtistTrackList
          v-bind="{ ...artistTrackListProps, ...artistTrackListListeners }"
        />
      </section>
    </template>
  </LibraryContentLayout>
</template>

<style scoped>
@import '../workspace/components/workspaceDetail.css';

</style>


