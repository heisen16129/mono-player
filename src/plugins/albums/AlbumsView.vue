<script setup lang="ts">
import { computed, ref } from 'vue';
import { Disc3, Music2, UserRound } from '@lucide/vue';
import { useScrollingState } from '../../composables/useScrollingState';
import { songCount, t } from '../../i18n';
import { usePlayerStore } from '../../stores/player';
import type { WorkspaceViewEmits, WorkspaceViewProps } from '../../types/workspace';
import type {} from '../track-table';
import type {} from '../library-content-layout';
import { usePluginContext } from '../remote-client/vue';
import AlbumArtwork from './AlbumArtwork.vue';
import WorkspaceSearchToolbar from '../workspace/components/WorkspaceSearchToolbar.vue';

defineProps<WorkspaceViewProps>();
const emit = defineEmits<WorkspaceViewEmits & { openLibrary: []; openArtists: []; 'update:modelValue': [value: string] }>();
const ctx = usePluginContext();
const TrackTable = ctx['mono.track-table'].component;
const LibraryContentLayout = ctx['mono.library-content-layout'].component;
const player = usePlayerStore();
const selectedName = ref<string | null>(null);
const { isScrolling, showScrolling } = useScrollingState();

const albums = computed(() => player.libraryStatistics.albums);

const selected = computed(() => albums.value.find(album => album.name === selectedName.value) ?? albums.value[0]);
</script>

<template>
  <LibraryContentLayout>
    <template #panel>
      <aside class="albums-panel">
        <header class="albums-header">
          <h1>{{ t(player.settings.locale, 'albums') }}</h1>
          <div class="header-actions">
            <button class="icon-button" type="button" :title="t(player.settings.locale, 'musicLibrary')" :aria-label="t(player.settings.locale, 'musicLibrary')" @click="emit('openLibrary')"><Music2 :size="18" /></button>
            <button class="icon-button" type="button" :title="t(player.settings.locale, 'artists')" :aria-label="t(player.settings.locale, 'artists')" @click="emit('openArtists')"><UserRound :size="18" /></button>
            <button class="icon-button" type="button" :title="t(player.settings.locale, 'albums')" :aria-label="t(player.settings.locale, 'albums')" aria-pressed="true"><Disc3 :size="18" /></button>
          </div>
        </header>
        <div class="albums-list transient-scrollbar" :class="{ 'is-scrolling': isScrolling }" :aria-label="t(player.settings.locale, 'albums')" @scroll="showScrolling()">
          <button
            v-for="{ name, count, tracks } in albums"
            :key="name"
            type="button"
            :class="{ selected: name === selected?.name }"
            @click="selectedName = name"
          >
            <AlbumArtwork :track="tracks[0]" />
            <span class="album-label">
              <strong>{{ name }}</strong>
              <small>{{ songCount(player.settings.locale, count) }}</small>
            </span>
          </button>
        </div>
      </aside>
    </template>
    <template #detail>
      <section class="workspace">
        <WorkspaceSearchToolbar
          :model-value="modelValue"
          :placeholder="t(player.settings.locale, 'searchPlaceholder')"
          @update:model-value="emit('update:modelValue', $event)"
        />
        <template v-if="selected">
        <header class="collection-hero collection-hero-compact">
          <AlbumArtwork class="collection-hero-cover" :track="selected.tracks[0]" :icon-size="34" />
          <div>
            <h2>{{ selected.name }}</h2>
            <p>{{ songCount(player.settings.locale, selected.count) }}</p>
          </div>
        </header>
        <TrackTable
          :label="selected.name"
          :tracks="selected.tracks"
          :active-track="activeTrack"
          :favorite-track-ids="favoriteTrackIds"
          :is-playing="isPlaying"
          class="album-track-table"
          scrollable
          wide
          disable-internal-paging
          enable-context-menu
          enable-artist-links
          @open-artist="emit('openArtist', $event)"
          @open-track-menu="(track, x, y) => emit('openTrackMenu', track, x, y)"
          @select-track="emit('selectTrack', $event)"
          @play-track="emit('playTrack', $event)"
          @toggle-favorite="emit('toggleFavorite', $event)"
        />
        </template>
      </section>
    </template>
  </LibraryContentLayout>
</template>

<style scoped>
@import '../workspace/components/collectionHeroLayout.css';
@import '../workspace/components/workspaceDetail.css';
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
.albums-header h1 { margin: 0; font-size: 18px; font-weight: 650; }
.header-actions { display: flex; gap: 4px; flex-shrink: 0; }
.header-actions .icon-button { width: 28px; height: 28px; }
.albums-list {
  display: grid;
  align-content: start;
  gap: 8px;
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-right: -12px;
  padding-right: 12px;
}
.collection-hero h2 { margin: 0 0 8px; font-size: 30px; overflow-wrap: anywhere; }
.collection-hero p { margin: 0; color: var(--smw-text-secondary); font-size: 14px; }
.album-track-table { flex: 1; }
.albums-list button {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  align-items: center;
  width: 100%;
  min-height: 54px;
  gap: 10px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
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
.album-label strong { font-size: 13px; font-weight: 620; }
.albums-list small { color: var(--smw-text-secondary); }
</style>
