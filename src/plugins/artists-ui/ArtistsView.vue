<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed, ref } from 'vue';
import { songCount, t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import { useLibraryGroupTracks } from '../library/composables/useLibraryGroupTracks';
import type { ArtistTrackListProps } from './types/artists';
import type { ArtistGroup } from '../../types/library';
import type { Track } from '../../types/music';
import ArtistHero from './components/ArtistHero.vue';
import { useSlotOutlet } from '../ui-slots/renderer';

const PanelSlot = useSlotOutlet();
import WorkspaceSearchToolbar from '../workspace-view/components/WorkspaceSearchToolbar.vue';
import ArtistTrackList from './components/ArtistTrackList.vue';
import CollectionHeroActions from '../workspace-view/components/CollectionHeroActions.vue';
import CollectionHeroPlayButton from '../workspace-view/components/CollectionHeroPlayButton.vue';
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


const player = usePlayerStore();

const selectedArtist = computed(() => {
  return props.artistGroups.find((group) => group.name === props.activeArtistName) ?? props.artistGroups[0] ?? null;
});

const { tracks, error } = useLibraryGroupTracks(
  () => {
    const artist = selectedArtist.value;
    return artist ? (artist.unknown ? null : artist.name) : undefined;
  },
  (library, name) => library.listArtistTracks(name, ''),
);

const artistHeroTitle = computed(() => {
  return selectedArtist.value?.name || t(readSetting('locale'), 'artists');
});

const artistHeroTrackCount = computed(() => {
  return songCount(readSetting('locale'), props.modelValue.trim() ? tracks.value.length : selectedArtist.value?.count ?? 0);
});

const artistTrackListProps = computed<ArtistTrackListProps>(() => ({
  activeTrack: props.activeTrack,
  favoriteTrackIds: props.favoriteTrackIds,
  isPlaying: props.isPlaying,
  label: t(readSetting('locale'), 'artistSongs'),
  queueOrigin: selectedArtist.value ? { type: 'artist', name: selectedArtist.value.unknown ? null : selectedArtist.value.name, query: props.modelValue } : undefined,
  tracks: selectedArtist.value ? tracks.value : null,
}));

const trackListRef = ref<InstanceType<typeof ArtistTrackList> | null>(null);
const actionState = computed(() => trackListRef.value?.getActionState?.() ?? { canPlayAll: false, canLocateCurrentTrack: false });

</script>

<template>
  <LibraryContentLayout class="artists-view">
    <template #panel>
      <PanelSlot name="artists.navigation" :slot-props="{
        activeArtistName, artistGroups,
      }" />
    </template>

    <template #detail>
      <section class="workspace content-page">
        <WorkspaceSearchToolbar
          :model-value="modelValue" live
          :placeholder="t(readSetting('locale'), 'searchPlaceholder')"
          @update:model-value="player.query = $event"
        />

        <ArtistHero :title="artistHeroTitle" :track-count-label="artistHeroTrackCount" :cover="selectedArtist?.cover">
          <template #actions>
            <CollectionHeroActions
              :tracks="tracks"
              :can-play="actionState.canPlayAll"
              :can-locate="actionState.canLocateCurrentTrack"
              :play-label="t(readSetting('locale'), 'playAll')"
              :locate-label="t(readSetting('locale'), 'locateCurrentTrack')"
              @locate="trackListRef?.locateCurrentTrack()"
            >
              <template #play>
                <CollectionHeroPlayButton
                  :disabled="!actionState.canPlayAll"
                  :label="t(readSetting('locale'), 'playAll')"
                  @play="trackListRef?.playAll()"
                />
              </template>
            </CollectionHeroActions>
          </template>
        </ArtistHero>

        <p v-if="error" role="alert">{{ error }}</p>
        <ArtistTrackList
          ref="trackListRef"
          v-bind="{ ...artistTrackListProps }"
        />
      </section>
    </template>
  </LibraryContentLayout>
</template>

<style scoped>
@import '../workspace-view/components/workspaceDetail.css';

</style>


