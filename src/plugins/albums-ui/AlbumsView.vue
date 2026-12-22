<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed, ref } from 'vue';
import { Disc3, Music2, UserRound } from '@lucide/vue';
import { useScrollingState } from '../../composables/useScrollingState';
import { useAlbumListVirtualScroll } from './composables/useAlbumListVirtualScroll';
import { songCount, t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import { useLibraryGroupTracks } from '../library/composables/useLibraryGroupTracks';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import type {} from '../track-table';
import type {} from '../library-content-layout';
import { usePluginContext } from '../remote-client/vue';
import AlbumArtwork from './AlbumArtwork.vue';
import WorkspaceSearchToolbar from '../workspace-view/components/WorkspaceSearchToolbar.vue';
import CollectionHeroActions from '../workspace-view/components/CollectionHeroActions.vue';
import CollectionHeroPlayButton from '../workspace-view/components/CollectionHeroPlayButton.vue';

const { activeTrack } = usePlaybackTrack();
const { isAudioPlaying: isPlaying } = usePlaybackClock();
const ctx = usePluginContext();
const TrackTable = ctx['mono.track-table'].component;
const LibraryContentLayout = ctx['mono.library-content-layout'].component;
const player = usePlayerStore();
const modelValue = computed(() => player.query);
const favoriteTrackIds = computed(() => player.favoriteTrackIds);
const albumState = ctx['mono.albums-ui'];
const selectedName = albumState.selectedName;
const { isScrolling, showScrolling } = useScrollingState();

const albums = computed(() => player.libraryStatistics.albums);

const selected = computed(() => albums.value.find(album => album.name === selectedName.value) ?? albums.value[0]);
const { tracks, error } = useLibraryGroupTracks(
  () => selected.value?.name, (library, name) => library.listAlbumTracks(name, ''),
);
const trackTableRef = ref<InstanceType<typeof TrackTable> | null>(null);
const actionState = computed(() => trackTableRef.value?.getActionState?.() ?? { canPlayAll: false, canLocateCurrentTrack: false });
const { setAlbumList, visibleAlbums, listStyle } = useAlbumListVirtualScroll(() => albums.value, albumState);
</script>

<template>
  <LibraryContentLayout>
    <template #panel>
      <aside class="albums-panel">
        <header class="albums-header">
          <h1>{{ t(readSetting('locale'), 'albums') }}</h1>
          <div class="header-actions">
            <button class="icon-button" type="button" :title="t(readSetting('locale'), 'musicLibrary')" :aria-label="t(readSetting('locale'), 'musicLibrary')" @click="ctx['mono.navigation'].open(ctx['mono.slots'].has('main.page', 'page.all-songs') ? 'page.all-songs' : 'page.library-home')"><Music2 :size="18" /></button>
            <button class="icon-button" type="button" :title="t(readSetting('locale'), 'artists')" :aria-label="t(readSetting('locale'), 'artists')" @click="ctx['mono.navigation'].open('page.artists')"><UserRound :size="18" /></button>
            <button class="icon-button" type="button" :title="t(readSetting('locale'), 'albums')" :aria-label="t(readSetting('locale'), 'albums')" aria-pressed="true"><Disc3 :size="18" /></button>
          </div>
        </header>
        <div :ref="setAlbumList" class="albums-list transient-scrollbar" :class="{ 'is-scrolling': isScrolling }" :aria-label="t(readSetting('locale'), 'albums')" @scroll="showScrolling()">
          <div class="albums-list-rows" :style="listStyle">
            <button
              v-for="{ name, count, cover } in visibleAlbums"
              :key="name"
              type="button"
              :class="{ selected: name === selected?.name }"
              @click="selectedName = name"
            >
              <AlbumArtwork :track="cover" />
              <span class="album-label">
                <strong>{{ name }}</strong>
                <small>{{ songCount(readSetting('locale'), count) }}</small>
              </span>
            </button>
          </div>
        </div>
      </aside>
    </template>
    <template #detail>
      <section class="workspace content-page">
        <WorkspaceSearchToolbar
          :model-value="modelValue" live
          :placeholder="t(readSetting('locale'), 'searchPlaceholder')"
          @update:model-value="player.query = $event"
        />
        <template v-if="selected">
        <header class="collection-hero collection-hero-compact">
          <AlbumArtwork class="collection-hero-cover" :track="selected.cover" :icon-size="34" />
          <div>
            <h2>{{ selected.name }}</h2>
            <p>{{ songCount(readSetting('locale'), modelValue.trim() ? tracks.length : selected.count) }}</p>
            <CollectionHeroActions
              :tracks="tracks"
              :can-play="actionState.canPlayAll"
              :can-locate="actionState.canLocateCurrentTrack"
              :play-label="t(readSetting('locale'), 'playAll')"
              :locate-label="t(readSetting('locale'), 'locateCurrentTrack')"
              @locate="trackTableRef?.locateCurrentTrack()"
            >
              <template #play>
                <CollectionHeroPlayButton
                  :disabled="!actionState.canPlayAll"
                  :label="t(readSetting('locale'), 'playAll')"
                  @play="trackTableRef?.playAll()"
                />
              </template>
            </CollectionHeroActions>
          </div>
        </header>
        <p v-if="error" role="alert">{{ error }}</p>
        <TrackTable
          ref="trackTableRef"
          :label="selected.name"
          :tracks="tracks"
          :queue-origin="{ type: 'album', name: selected.name, query: modelValue }"
          :active-track="activeTrack"
          :favorite-track-ids="favoriteTrackIds"
          :is-playing="isPlaying"
          class="album-track-table"
          scrollable
          wide
          enable-context-menu
        />
        </template>
      </section>
    </template>
  </LibraryContentLayout>
</template>

<style scoped>
@import '../workspace-view/components/collectionHeroLayout.css';
@import '../workspace-view/components/workspaceDetail.css';
.albums-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
  height: 100%;
  min-height: 0;
  padding: 18px 20px 20px;
  overflow: hidden;
  border-right: 1px solid var(--smw-library-border);
  background: var(--smw-library-bg);
}
.albums-header { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.albums-header h1 { margin: 0; font: var(--smw-font-panel-title);  }
.header-actions { display: flex; gap: 4px; flex-shrink: 0; }
.header-actions .icon-button { width: 28px; height: 28px; }
.albums-list {
  display: grid;
  align-content: start;
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-right: -12px;
  padding-right: 12px;
}
.albums-list-rows {
  display: grid;
  align-content: start;
  gap: var(--album-row-gap);
  overflow-anchor: none;
}
.collection-hero h2 { margin: 0 0 8px; font: var(--smw-font-page-title); overflow-wrap: anywhere; }
.collection-hero p { margin: 0; color: var(--smw-text-secondary); font: var(--smw-font-caption); }
.album-track-table { flex: 1; }
.albums-list button {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  align-items: center;
  height: var(--album-row-height);
  gap: 10px;
  margin-right: -12px;
  padding: 4px 8px;
  border: 0;
  border-radius: 8px;
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.albums-list button:hover, .albums-list button.selected { background: var(--smw-bg-selected); }
.album-label strong, .album-label small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.album-label strong { font: var(--smw-font-nav);  }
.albums-list small { color: var(--smw-text-secondary);   font: var(--smw-font-caption);
}
</style>
