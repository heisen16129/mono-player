<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { SlotOutlet } from '../ui-slots/renderer';
import { t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import { usePageSnapshot } from '../../plugin-host/state/usePageSnapshot';
import { computed } from 'vue';
import { useNavigationState } from '../navigation/useState';
import { usePluginService } from '../remote-client/useService';
import { useSearchState } from '../discover-ui/useSearchState';
import type {} from '../discover-ui';
const player = usePlayerStore();

const { activeCollection, activeFolderPath, activeLibraryFilter, activeView } = useNavigationState();
const downloadsActive = computed(() => activeView.value === 'downloads');
const { isOnlineSearchOpen: activeOnlineSearch } = useSearchState(usePluginService('mono.discover-ui.search'));
const library = () => {
  const service = player.getLibraryService();
  if (!service) throw new Error('Core library service is unavailable');
  return service;
};
const { data: overview } = usePageSnapshot(
  async () => library().overview(),
  async changed => {
    const service = library();
    const stopLibrary = service.state.subscribe(changed);
    try {
      const stopRecent = await service.on('recentChanged', changed);
      return () => { stopLibrary(); stopRecent(); };
    } catch (error) {
      stopLibrary();
      throw error;
    }
  },
);

</script>

<template>
  <aside class="library-panel">
    <div class="panel-title">
      <h1>{{ t(readSetting('locale'), 'musicLibrary') }}</h1>
      <div class="panel-title-actions">
        <SlotOutlet name="library.header-actions" :slot-props="{
          locale: readSetting('locale'),
        }" />
      </div>
    </div>

    <div class="quick-list">
      <SlotOutlet name="library.navigation-actions" :slot-props="{
        locale: readSetting('locale'),
        allCount: overview?.allCount ?? 0,
        recentAddedCount: overview?.recentAddedCount ?? 0,
        recentPlayedCount: overview?.recentPlayedCount ?? 0,
        allSelected: !downloadsActive && !activeOnlineSearch && activeCollection === 'all' && activeLibraryFilter === 'all' && !activeFolderPath,
        recentAddedSelected: !downloadsActive && activeLibraryFilter === 'recentAdded',
        recentPlayedSelected: !downloadsActive && activeLibraryFilter === 'recentPlayed',
      }" />
    </div>

    <div class="divider"></div>

    <section class="playlist-section" id="folders">
      <SlotOutlet name="library.folders"  />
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
  font: var(--smw-font-panel-title);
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
