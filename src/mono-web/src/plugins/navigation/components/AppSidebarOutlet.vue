<script setup lang="ts">
import { computed } from 'vue';
import PrimarySidebar from './PrimarySidebar.vue';
import type { AppSidebarOutletProps, PrimarySidebarProps } from '../types/sidebar';

const props = defineProps<AppSidebarOutletProps>();


const primarySidebarProps = computed<PrimarySidebarProps>(() => ({
  activeCollection: props.activeCollection,
  activeLibraryFilter: props.isLibraryPanelMode && props.activeLibraryFilter === 'recentAdded' ? 'all' : props.activeLibraryFilter,
  activePlaylistId: props.activePlaylistId,
  activeView: props.activeView,
  collapsed: props.collapsed,
  playlists: props.playlists,
}));

</script>

<template>
  <PrimarySidebar
    v-bind="primarySidebarProps"
  />
</template>


