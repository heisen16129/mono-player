<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../navigation';
import type { ComponentPublicInstance } from 'vue';
import { computed, nextTick, ref, watch } from 'vue';
import { useScrollingState } from '../../composables/useScrollingState';
import { useFixedDurationScroll } from '../../composables/useFixedDurationScroll';
import { songCount, t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import type { ArtistGroup } from '../../types/library';
import EmptyState from '../empty-state/EmptyState.vue';
import ArtistListHeader from './components/ArtistListHeader.vue';
import ArtistListRow from './components/ArtistListRow.vue';

type ArtistListRowInstance = InstanceType<typeof ArtistListRow>;

const props = defineProps<{
  activeArtistName: string | null;
  artistGroups: ArtistGroup[];
}>();


const player = usePlayerStore();
const navigation = usePluginContext().get('mono.navigation')!;
const artistRowRefs = ref(new Map<string, HTMLElement>());
const artistList = ref<HTMLElement>();
const { scrollIntoView } = useFixedDurationScroll();
const { isScrolling: isArtistListScrolling, showScrolling: showArtistListScrolling } = useScrollingState();

const selectedArtist = computed(() => {
  return props.artistGroups.find((group) => group.name === props.activeArtistName) ?? props.artistGroups[0] ?? null;
});

const totalTrackCount = computed(() => {
  return player.libraryStatistics.artistTrackCount;
});

const artistSummary = computed(() => {
  return `${player.libraryStatistics.artistCount} 位 · ${songCount(readSetting('locale'), totalTrackCount.value)}`;
});

function setArtistRowRef(name: string, element: Element | ComponentPublicInstance | null) {
  if (element instanceof HTMLElement) {
    artistRowRefs.value.set(name, element);
    return;
  }

  const rowElement = (element as ArtistListRowInstance | null)?.rowElement ?? null;
  if (rowElement) {
    artistRowRefs.value.set(name, rowElement);
    return;
  }

  artistRowRefs.value.delete(name);
}

async function scrollSelectedArtistIntoView() {
  const name = selectedArtist.value?.name;
  if (!name) return;

  await nextTick();
  scrollIntoView(artistList.value, artistRowRefs.value.get(name));
}

function handleArtistListScroll() {
  showArtistListScrolling();
}

watch(
  () => selectedArtist.value?.name,
  () => {
    scrollSelectedArtistIntoView();
  },
  { immediate: true },
);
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
      <ArtistListRow
        v-for="group in artistGroups"
        :key="group.name"
        :ref="(element) => setArtistRowRef(group.name, element)"
        :name="group.name"
        :cover="group.cover"
        :selected="selectedArtist?.name === group.name"
        :song-count-label="songCount(readSetting('locale'), group.count)"
        @select="navigation.selectArtist(group.name)"
      />

      <EmptyState v-if="artistGroups.length === 0" :message="t(readSetting('locale'), 'emptyArtists')" />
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
  gap: 2px;
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-right: -12px;
  padding-right: 12px;
}
</style>
