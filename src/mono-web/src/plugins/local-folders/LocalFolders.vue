<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { SlotOutlet } from '../ui-slots/renderer';
import { songCount, t } from '../ui-language/i18n';
import { usePageSnapshot } from '../../plugin-host/state/usePageSnapshot';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { useNavigationState } from '../navigation/useState';
import LibraryFolderRow from './components/LibraryFolderRow.vue';
import EmptyState from '../empty-state/EmptyState.vue';
defineProps<{ onOpenFolder: (path: string) => void }>();
const player = usePlayerStore();
const locale = computed(() => readSetting('locale'));
const { activeFolderPath, activeView } = useNavigationState();
const downloadsActive = computed(() => activeView.value === 'downloads');
const tones = ['desk', 'night', 'mist', 'road'] as const;
const library = () => {
  const service = player.getLibraryService();
  if (!service) throw new Error('Core library service is unavailable');
  return service;
};
const { data: folders } = usePageSnapshot(
  async () => {
    const service = library();
    return service.folderSummaries(service.state.getSnapshot().directories);
  },
  async changed => library().state.subscribe(changed),
);
const localFolders = computed(() => (folders.value ?? []).map((folder, index) => ({ ...folder, tone: tones[index % tones.length] })));
</script>
<template>
  <div class="folders">
    <div class="section-heading"><span>{{ t(locale, 'localFolders') }}</span><SlotOutlet name="library.folder-actions" :slot-props="{ locale }" /></div>
    <LibraryFolderRow v-for="folder in localFolders" :key="folder.path" :count-label="songCount(locale, folder.count)" :folder="folder" :selected="!downloadsActive && activeFolderPath === folder.path" @open="onOpenFolder" />
    <EmptyState v-if="localFolders.length === 0" class-name="empty-folder-note" :message="t(locale, 'emptyFolders')" />
  </div>
</template>
<style scoped>
.folders { display: grid; gap: 8px; overflow: auto; }
.section-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--smw-text-secondary); font: var(--smw-font-caption); }
:deep(.empty-folder-note) { margin: 4px 8px 0; color: var(--smw-text-secondary); font: var(--smw-font-caption); }
</style>
