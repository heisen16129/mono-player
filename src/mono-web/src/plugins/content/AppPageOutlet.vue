<script setup lang="ts">
import { useNavigationState } from '../navigation/useState';
import { useNotifications } from '../notifications/composables/useNotifications';
import { computed, defineComponent, h, onScopeDispose, ref } from 'vue';
import { useLayoutPanel } from '../../plugin-host/ui/context';
import { usePluginContext } from '../remote-client/vue';
import { useKeyedSlotEntry } from '../ui-slots/renderer';
import { usePageSlotOutlet } from '../ui-slots/PageSlotOutlet';
import PluginSurfaceBoundary from '../../plugin-host/ui/components/PluginSurfaceBoundary.vue';
import type { PageSelection } from '../ui-slots/pages';
import type { AppPageOutletEmits } from './types/pageOutlet';

const navigation = useNavigationState();
const props = computed(() => ({activeArtistName:navigation.activeArtistName.value,activeCollection:navigation.activeCollection.value,
  activeFolderPath:navigation.activeFolderPath.value,activeLibraryFilter:navigation.activeLibraryFilter.value,activePlaylistId:navigation.activePlaylistId.value,
  activeView:navigation.activeView.value,isLibraryPanelMode:navigation.isLibraryPanelMode.value}));
const { notify } = useNotifications();
const emit = (event: keyof AppPageOutletEmits, message: string, variant?: 'success' | 'error') => { if (event === 'notify') notify(message, variant); };
const pages = usePluginContext()['mono.pages'];
const revision = ref(0);
onScopeDispose(pages.subscribe(() => { revision.value++; }));
const panel = useLayoutPanel();
const selection = computed(() => {
  void revision.value;
  const context = { state: props.value, emit };
  return panel.value?.panelId
    ? pages.resolve(panel.value.panelId, context, panel.value.props)
    : pages.select(context);
});
const selectedEntry = useKeyedSlotEntry('main.page', () => selection.value?.key);
const PageSlot = usePageSlotOutlet(pages, 'main.page');
function renderPage(page: PageSelection): ReturnType<typeof h> {
  return h(PageSlot, { entryKey: page.key, slotProps: page.props },
    Object.fromEntries(Object.entries(page.children ?? {}).map(([name, child]) => [name, () => renderPage(child)])));
}
const Page = defineComponent({ setup: () => () => selection.value ? renderPage(selection.value) : null });
</script>
<template>
  <div class="app-page-outlet">
    <PluginSurfaceBoundary :key="selection?.key" :reset-key="selectedEntry?.owner.token" :available="!!selectedEntry">
      <Page />
    </PluginSurfaceBoundary>
  </div>
</template>
<style scoped>
.app-page-outlet { height:100%; min-width:0; min-height:0; overflow:hidden; }
</style>
