<script setup lang="ts">
import { Clock3, Download, History, Music2 } from '@lucide/vue';
import { computed } from 'vue';
import { SlotOutlet } from '../ui-renderer/renderer';
import { songCount, t } from '../../i18n';
import { usePlayerStore } from '../../stores/player';
import type { LibraryPanelEmits, LibraryPanelProps } from '../../types/library';
import LibraryFolderEmptyState from './components/LibraryFolderEmptyState.vue';
import LibraryFolderRow from './components/LibraryFolderRow.vue';
import LibraryQuickRow from './components/LibraryQuickRow.vue';

const player = usePlayerStore();
const recentPlayedCount = computed(() => player.libraryListTotals.recentPlayedTracks.count);

defineProps<LibraryPanelProps>();

const emit = defineEmits<LibraryPanelEmits>();
</script>

<template>
  <aside class="library-panel">
    <div class="panel-title">
      <h1>{{ t(player.settings.locale, 'musicLibrary') }}</h1>
      <div class="panel-title-actions">
        <SlotOutlet name="library.header-actions" :slot-props="{
          locale: player.settings.locale,
          onOpenAll: () => emit('openAll'),
          onOpenAlbums: () => emit('openAlbums'),
          onOpenArtists: () => emit('openArtists'),
        }" />
      </div>
    </div>

    <div class="quick-list">
      <LibraryQuickRow
        :count-label="songCount(player.settings.locale, player.libraryListTotals.tracks.count)"
        :selected="!downloadsActive && !activeOnlineSearch && activeCollection === 'all' && activeLibraryFilter === 'all' && !activeFolderPath"
        :title="t(player.settings.locale, 'allSongs')"
        @select="emit('openAll')"
      >
        <template #icon><Music2 :size="19" /></template>
      </LibraryQuickRow>
      <LibraryQuickRow
        :count-label="songCount(player.settings.locale, recentAddedCount)"
        :selected="!downloadsActive && activeLibraryFilter === 'recentAdded'"
        :title="t(player.settings.locale, 'recentAdded')"
        @select="emit('openRecentAdded')"
      >
        <template #icon><Clock3 :size="19" /></template>
      </LibraryQuickRow>
      <LibraryQuickRow
        :count-label="songCount(player.settings.locale, recentPlayedCount)"
        :selected="!downloadsActive && activeLibraryFilter === 'recentPlayed'"
        :title="t(player.settings.locale, 'recentPlayed')"
        @select="emit('openRecentPlayed')"
      >
        <template #icon><History :size="19" /></template>
      </LibraryQuickRow>
      <LibraryQuickRow
        v-if="showDownloads"
        count-label=""
        :selected="Boolean(downloadsActive)"
        :title="t(player.settings.locale, 'downloadManager')"
        @select="emit('openDownloads')"
      >
        <template #icon><Download :size="19" /></template>
      </LibraryQuickRow>
    </div>

    <div class="divider"></div>

    <section class="playlist-section" id="folders">
      <SlotOutlet name="library.folder-header" :slot-props="{ locale: player.settings.locale, onOpenScanDialog: () => emit('openScanDialog') }" />

      <LibraryFolderRow
        v-for="folder in localFolders"
        :key="folder.path"
        :count-label="songCount(player.settings.locale, folder.count)"
        :folder="folder"
        :selected="!downloadsActive && activeFolderPath === folder.path"
        @open="emit('openFolder', $event)"
      />

      <LibraryFolderEmptyState v-if="localFolders.length === 0" :message="t(player.settings.locale, 'emptyFolders')" />
    </section>
  </aside>
</template>

<style scoped>
.library-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  min-height: 0;
  height: 100%;
  padding: 18px 20px 20px;
  overflow: hidden;
  border-right: 1px solid var(--smw-library-border);
  background: var(--smw-library-bg);
}

.panel-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.panel-title h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}

.panel-title-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.panel-title-actions .icon-button {
  width: 28px;
  height: 28px;
}

.quick-list {
  display: grid;
  gap: 2px;
}

.divider {
  height: 1px;
  background: var(--smw-border);
}

.playlist-section {
  display: grid;
  gap: 8px;
  overflow: auto;
}

</style>
