<script setup lang="ts">
import { computed } from 'vue';
import AppSidebarOutlet from './components/AppSidebarOutlet.vue';
import { useNavigationState } from './useState';
import { usePluginService } from '../remote-client/useService';
import { useSidebarState } from '../ui-layout/useSidebarState';
import { usePlayerStore } from '../../stores/player';
import { useLayoutPanel } from '../../plugin-host/ui/context';
import type { AppSidebarOutletProps } from './types/sidebar';
const player = usePlayerStore(), navigation = useNavigationState();
const { isSidebarCollapsed } = useSidebarState(usePluginService('mono.layout'));
const panel = useLayoutPanel();
const props = computed<AppSidebarOutletProps>(() => ({activeCollection:navigation.activeCollection.value,
  activeLibraryFilter:navigation.activeLibraryFilter.value,activePlaylistId:panel.value?.panelId ? null : navigation.activePlaylistId.value,
  activeView:panel.value?.panelId ? 'plugin-page' : navigation.activeView.value,isLibraryPanelMode:navigation.isLibraryPanelMode.value,
  collapsed:isSidebarCollapsed.value,playlists:player.playlists ?? [],
}));
</script>
<template><AppSidebarOutlet v-bind="props" /></template>
