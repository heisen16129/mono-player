<script setup lang="ts">
import AppLayout from './components/AppLayout.vue';
import AppPageOutlet from './AppPageOutlet.vue';
import { resolveAppLayoutVariant } from '../../composables/useAppLayoutVariant';
import { useAppMainContentOutletBindings } from '../../composables/useAppMainContentOutletBindings';
import type { AppMainContentEmits, AppMainContentProps } from '../../types/appMainContent';
import { onMounted } from 'vue';
import { useLibraryPanelService } from '../../plugin-host/ui/context';
import { useLibraryPanelResize } from '../../composables/useLibraryPanelResize';

const props = defineProps<AppMainContentProps>();
const panel = useLibraryPanelService();
const { appGridStyle, isResizingLibraryPanel, loadLibraryPanelWidth, startLibraryPanelResize } = useLibraryPanelResize(panel, async () => {
  if (!panel.value) throw new Error('Library panel service is unavailable');
  return panel.value;
});
onMounted(() => { void loadLibraryPanelWidth().catch(error => console.warn('Layout width could not be restored', error)); });

const emit = defineEmits<AppMainContentEmits>();

const {
  pageOutletListeners,
  pageOutletProps,
} = useAppMainContentOutletBindings(props, emit);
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
    <AppPageOutlet
      v-bind="{ ...pageOutletProps, ...pageOutletListeners }"
    />
  </AppLayout>
</template>
