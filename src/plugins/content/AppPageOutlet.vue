<script setup lang="ts">
import { useLayoutPanel } from '../../plugin-host/ui/context';
import { computed, ref, watch } from 'vue';
import { useSlotOutlet, useKeyedSlotEntry } from '../ui-renderer/renderer';
import PluginSurfaceBoundary from '../../plugin-host/ui/components/PluginSurfaceBoundary.vue';
import { useAppPageOutletBindings } from '../../composables/useAppPageOutletBindings';
import { isLibraryHomeOutlet, isWorkspaceOutlet } from '../../composables/useAppPageOutletMode';
import type { AppPageOutletEmits, AppPageOutletProps } from '../../types/appPageOutlet';

const AppArtistsPageOutlet = useKeyedSlotEntry('main.page', 'page.artists');
const AppDiscoverPageOutlet = useKeyedSlotEntry('main.page', 'page.discover');
const AppDownloadsPageOutlet = useKeyedSlotEntry('main.page', 'page.downloads');
const AppLibraryHomePageOutlet = useKeyedSlotEntry('main.page', 'page.library-home');
const AppThemesPageOutlet = useKeyedSlotEntry('main.page', 'page.ui-theme');
const AppPluginManagerPageOutlet = useKeyedSlotEntry('main.page', 'page.ui-plugin-manager');
const AppWorkspacePageOutlet = useKeyedSlotEntry('main.page', 'page.workspace');

const props = defineProps<AppPageOutletProps>();
const PageSlot = useSlotOutlet();
const selectedPanel = useLayoutPanel();
const selectedPage = useKeyedSlotEntry('main.page', () => selectedPanel.value?.panelId);
const pageSurfaceKey = computed(() => selectedPanel.value?.panelId ?? (
  props.activeView === 'downloads' || isLibraryHomeOutlet(props.activeView, props.activeCollection, props.isLibraryPanelMode)
    ? 'page.library-home' : props.activeView
));
const activePageSurface = computed(() => {
  if (selectedPanel.value?.panelId) return selectedPage.value?.owner.token;
  if(props.activeView==='downloads')return AppLibraryHomePageOutlet.value && AppDownloadsPageOutlet.value
    ? [AppLibraryHomePageOutlet.value.owner.token, AppDownloadsPageOutlet.value.owner.token] : undefined;
  if(isLibraryHomeOutlet(props.activeView,props.activeCollection,props.isLibraryPanelMode))return AppLibraryHomePageOutlet.value?.owner.token;
  if(props.activeView==='discover')return AppDiscoverPageOutlet.value?.owner.token;
  if(isWorkspaceOutlet(props.activeView,props.activeCollection,props.isLibraryPanelMode))return AppWorkspacePageOutlet.value?.owner.token;
  if(props.activeView==='artists')return AppArtistsPageOutlet.value?.owner.token;
  if(props.activeView==='themes')return AppThemesPageOutlet.value?.owner.token;
  if(props.activeView==='plugins')return AppPluginManagerPageOutlet.value?.owner.token;
  return undefined;
});

const emit = defineEmits<AppPageOutletEmits>();
const openLibraryInAlbums = ref(false);
watch(() => props.activeView, (view, previous) => {
  if (previous !== 'artists' || (view !== 'library' && view !== 'downloads')) {
    openLibraryInAlbums.value = false;
  }
}, { flush: 'sync' });

function openAlbumsFromArtists() {
  openLibraryInAlbums.value = true;
  emit('returnToLocalLibrary');
}

const {
  artistsPageOutletListeners,
  artistsPageOutletProps,
  discoverPageOutletListeners,
  discoverPageOutletProps,
  downloadsPageOutletListeners,
  downloadsPageOutletProps,
  libraryHomePageOutletListeners,
  libraryHomePageOutletProps,
  pluginManagerPageOutletListeners,
  workspacePageOutletListeners,
  workspacePageOutletProps,
} = useAppPageOutletBindings(props, emit);
</script>

<template>
  <div class="app-page-outlet">
    <PluginSurfaceBoundary :key="pageSurfaceKey" :reset-key="activePageSurface" :available="!!activePageSurface">
    <PageSlot v-if="selectedPanel?.panelId" name="main.page" :entry-key="selectedPanel.panelId" :slot-props="selectedPanel.props" />
    <PageSlot name="main.page" entry-key="page.library-home"
      v-else-if="activeView === 'downloads' || isLibraryHomeOutlet(activeView, activeCollection, isLibraryPanelMode)"
      :slot-props="{ ...libraryHomePageOutletProps, ...libraryHomePageOutletListeners, downloadsActive: activeView === 'downloads', openInAlbums: openLibraryInAlbums }"
    >
      <template v-if="activeView === 'downloads' && !openLibraryInAlbums" #detail>
        <PageSlot name="main.page" entry-key="page.downloads" :slot-props="{ ...downloadsPageOutletProps, ...downloadsPageOutletListeners }" />
      </template>
    </PageSlot>

    <PageSlot name="main.page" entry-key="page.discover"
      v-else-if="activeView === 'discover'"
      :slot-props="{ ...discoverPageOutletProps, ...discoverPageOutletListeners }"
    />

    <PageSlot name="main.page" entry-key="page.workspace"
      v-else-if="isWorkspaceOutlet(activeView, activeCollection, isLibraryPanelMode)"
      :slot-props="{ ...workspacePageOutletProps, ...workspacePageOutletListeners }"
    />

    <PageSlot name="main.page" entry-key="page.artists"
      v-else-if="activeView === 'artists'"
      :slot-props="{ ...artistsPageOutletProps, ...artistsPageOutletListeners, onOpenAlbums: openAlbumsFromArtists }"
    />

    <PageSlot name="main.page" entry-key="page.ui-theme" v-else-if="activeView === 'themes'" />
    <PageSlot name="main.page" entry-key="page.ui-plugin-manager"
      v-else-if="activeView === 'plugins'"
      :slot-props="pluginManagerPageOutletListeners"
    />
    </PluginSurfaceBoundary>
  </div>
</template>

<style scoped>
.app-page-outlet {
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
</style>

