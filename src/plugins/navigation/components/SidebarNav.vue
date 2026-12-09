<script setup lang="ts">
import { computed } from 'vue';
import { useSlotOutlet } from '../../ui-slots/renderer';
const NavigationSlot = useSlotOutlet();
import type { SidebarMainNavLinksProps } from '../../navigation-menu/types/sidebar';
import type { SidebarNavProps } from '../types/sidebar';
import type { SidebarFavoritesNavLinkProps } from '../../favorites-ui/types/sidebar';
import type { SidebarPlaylistCreateControlProps, SidebarPlaylistNavListProps } from '../../playlist/page/types/sidebar';

const props = defineProps<SidebarNavProps>();


const sidebarMainNavLinksProps = computed<SidebarMainNavLinksProps>(() => ({
  activePlaylistId: props.activePlaylistId,
  activeCollection: props.activeCollection,
  activeLibraryFilter: props.activeLibraryFilter,
  activeView: props.activeView,
  collapsed: props.collapsed,
  locale: props.locale,
}));

const sidebarPlaylistNavListProps = computed<SidebarPlaylistNavListProps>(() => ({
  activePlaylistId: props.activePlaylistId,
  collapsed: props.collapsed,
  playlists: props.playlists,
}));

const sidebarPlaylistCreateControlProps = computed<SidebarPlaylistCreateControlProps>(() => ({
  collapsed: props.collapsed,
  locale: props.locale,
}));

const sidebarFavoritesNavLinkProps = computed<SidebarFavoritesNavLinkProps>(() => ({
  active: props.activeView === 'library' && props.activeCollection === 'favorites',
  collapsed: props.collapsed,
  locale: props.locale,
}));

</script>

<template>
  <nav class="main-nav" :class="{ 'is-collapsed': collapsed }" aria-label="Main navigation">
    <NavigationSlot name="navigation.menu" :slot-props="{ ...sidebarMainNavLinksProps }" />
    <NavigationSlot name="navigation.playlist-create" :slot-props="{ ...sidebarPlaylistCreateControlProps }" />
    <NavigationSlot name="navigation.favorites" :slot-props="{ ...sidebarFavoritesNavLinkProps }" />
    <NavigationSlot name="navigation.playlists" :slot-props="{ ...sidebarPlaylistNavListProps }" />
  </nav>
</template>

<style scoped>
.main-nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  flex: 1 1 auto;
  min-height: 0;
}

</style>


