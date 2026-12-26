<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../navigation';
import { computed, useTemplateRef } from 'vue';
import { useScrollingState } from '../../composables/useScrollingState';
import { useArtistListVirtualScroll } from './composables/useArtistListVirtualScroll';
import { songCount, t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import type { ArtistGroup } from '../../types/library';
import EmptyState from '../empty-state/EmptyState.vue';
import ArtistListHeader from './components/ArtistListHeader.vue';
import ArtistListRow from './components/ArtistListRow.vue';

const props = defineProps<{
  activeArtistName: string | null;
  artistGroups: ArtistGroup[];
}>();


const player = usePlayerStore();
const navigation = usePluginContext().get('mono.navigation')!;
const { isScrolling: isArtistListScrolling, showScrolling: showArtistListScrolling } = useScrollingState();

const selectedArtist = computed(() => {
  return props.artistGroups.find((group) => group.name === props.activeArtistName) ?? props.artistGroups[0] ?? null;
});
const { visibleArtists, listStyle, measure } = useArtistListVirtualScroll(
  useTemplateRef<HTMLElement>('artistList'),
  () => props.artistGroups,
  () => selectedArtist.value?.name,
);

const totalTrackCount = computed(() => {
  return player.libraryStatistics.artistTrackCount;
});

const artistSummary = computed(() => {
  return `${player.libraryStatistics.artistCount} 位 · ${songCount(readSetting('locale'), totalTrackCount.value)}`;
});

function handleArtistListScroll() {
  measure();
  showArtistListScrolling();
}
</script>

<template>
  <aside class="library-panel artists-panel">
    <ArtistListHeader :title="t(readSetting('locale'), 'artists')" :summary="artistSummary" />

    <div
      ref="artistList"
      class="artists-list transient-scrollbar"
      :class="{ 'is-scrolling': isArtistListScrolling }"
      :aria-label="t(readSetting('locale'), 'artistsList')"
      @scroll="handleArtistListScroll"
    >
      <EmptyState v-if="artistGroups.length === 0" :message="t(readSetting('locale'), 'emptyArtists')" />
      <div v-else class="artists-list-rows" :style="listStyle">
        <ArtistListRow
          v-for="group in visibleArtists"
          :key="group.name"
          :name="group.name"
          :cover="group.cover"
          :selected="selectedArtist?.name === group.name"
          :song-count-label="songCount(readSetting('locale'), group.count)"
          @select="navigation.selectArtist(group.name)"
        />
      </div>
    </div>
  </aside>
</template>

<style scoped>
.artists-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  min-width: 0;
  min-height: 0;
  height: 100%;
  padding: 18px 20px 20px;
  overflow: hidden;
  border-right: 1px solid var(--smw-library-border);
  background: var(--smw-library-bg);
}

.artists-list {
  display: grid;
  align-content: start;
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-right: -12px;
  padding-right: 12px;
}

.artists-list-rows {
  display: grid;
  grid-auto-rows: var(--artist-row-height);
  gap: var(--artist-row-gap);
}
</style>
