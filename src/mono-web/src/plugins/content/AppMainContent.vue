<script setup lang="ts">
import AppLayout from './components/AppLayout.vue';
import AppPageOutlet from './AppPageOutlet.vue';
import { resolveAppLayoutVariant } from './composables/useAppLayoutVariant';
import { useNavigationState } from '../navigation/useState';
import { usePluginService } from '../remote-client/useService';
import { useLyricsViewVisibility } from '../lyrics-page-ui/composables/useLyricsViewVisibility';
import { useAppShellState } from './composables/useAppShellState';
import { usePlayerStore } from '../../stores/player';
import type {} from '../lyrics-page-ui';
import { onMounted } from 'vue';
import { useLibraryPanelService } from '../../plugin-host/ui/context';
import { useLibraryPanelResize } from './composables/useLibraryPanelResize';

const {activeView,activePlaylistId,activeCollection,isLibraryPanelMode,activeLibraryFilter} = useNavigationState();
const {isLibraryVisible} = useLyricsViewVisibility(usePluginService('mono.lyrics-page-ui.presentation'));
const {shouldShowLibraryResizeHandle} = useAppShellState({activeView,activeCollection,isLibraryPanelMode,player:usePlayerStore()});
const panel = useLibraryPanelService();
const { appGridStyle, isResizingLibraryPanel, loadLibraryPanelWidth, startLibraryPanelResize } = useLibraryPanelResize(panel, async () => {
  if (!panel.value) throw new Error('Library panel service is unavailable');
  return panel.value;
});
onMounted(() => { void loadLibraryPanelWidth().catch(error => console.warn('Layout width could not be restored', error)); });


</script>

<template>
  <AppLayout
    :visible="isLibraryVisible"
    :resizing-panel="isResizingLibraryPanel"
    :show-resize-handle="shouldShowLibraryResizeHandle"
    :style="appGridStyle"
    :variant="resolveAppLayoutVariant(activeView, activePlaylistId, activeCollection, isLibraryPanelMode, activeLibraryFilter)"
    @start-library-panel-resize="startLibraryPanelResize"
  >
    <AppPageOutlet />
  </AppLayout>
</template>
