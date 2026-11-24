<script setup lang="ts">
import { computed } from 'vue';
import { useSlotOutlet } from '../../ui-renderer/renderer';
const NavigationSlot = useSlotOutlet();
import type {
  SidebarMainNavLinksListeners,
  SidebarMainNavLinksProps,
  SidebarNavEmits,
  SidebarNavProps,
  SidebarFavoritesNavLinkListeners,
  SidebarFavoritesNavLinkProps,
  SidebarPlaylistCreateControlListeners,
  SidebarPlaylistCreateControlProps,
  SidebarPlaylistNavListListeners,
  SidebarPlaylistNavListProps,
} from '../../../types/sidebar';

const props = defineProps<SidebarNavProps>();

const emit = defineEmits<SidebarNavEmits>();

const sidebarMainNavLinksProps = computed<SidebarMainNavLinksProps>(() => ({
  activeCollection: props.activeCollection,
  activeLibraryFilter: props.activeLibraryFilter,
  activeView: props.activeView,
  collapsed: props.collapsed,
  hasMusicSourcePlugin: props.hasMusicSourcePlugin,
  locale: props.locale,
  showDownloads: props.showDownloads,
}));

const sidebarMainNavLinksListeners: SidebarMainNavLinksListeners = {
  onOpenArtists: () => emit('openArtists'),
  onOpenDiscover: () => emit('openDiscover'),
  onOpenDownloads: () => emit('openDownloads'),
  onOpenLibrary: () => emit('openLibrary'),
  onOpenPlugins: () => emit('openPlugins'),
  onOpenRecentAdded: () => emit('openRecentAdded'),
  onOpenRecentPlayed: () => emit('openRecentPlayed'),
};

const sidebarPlaylistNavListProps = computed<SidebarPlaylistNavListProps>(() => ({
  activePlaylistId: props.activePlaylistId,
  collapsed: props.collapsed,
  playlists: props.playlists,
}));

const sidebarPlaylistNavListListeners: SidebarPlaylistNavListListeners = {
  onOpenPlaylist: (...args) => emit('openPlaylist', ...args),
  onOpenPlaylistMenu: (...args) => emit('openPlaylistMenu', ...args),
};

const sidebarPlaylistCreateControlProps = computed<SidebarPlaylistCreateControlProps>(() => ({
  collapsed: props.collapsed,
  locale: props.locale,
}));

const sidebarPlaylistCreateControlListeners: SidebarPlaylistCreateControlListeners = {
  onCreatePlaylist: () => emit('createPlaylist'),
};

const sidebarFavoritesNavLinkProps = computed<SidebarFavoritesNavLinkProps>(() => ({
  active: props.activeView === 'library' && props.activeCollection === 'favorites',
  collapsed: props.collapsed,
  locale: props.locale,
}));

const sidebarFavoritesNavLinkListeners: SidebarFavoritesNavLinkListeners = {
  onOpenFavorites: () => emit('openFavorites'),
};
</script>

<template>
  <nav class="main-nav" :class="{ 'is-collapsed': collapsed }" aria-label="Main navigation">
    <NavigationSlot name="navigation.menu" :slot-props="{ ...sidebarMainNavLinksProps, ...sidebarMainNavLinksListeners }" />
    <NavigationSlot name="navigation.playlist-create" :slot-props="{ ...sidebarPlaylistCreateControlProps, ...sidebarPlaylistCreateControlListeners }" />
    <NavigationSlot name="navigation.favorites" :slot-props="{ ...sidebarFavoritesNavLinkProps, ...sidebarFavoritesNavLinkListeners }" />
    <NavigationSlot name="navigation.playlists" :slot-props="{ ...sidebarPlaylistNavListProps, ...sidebarPlaylistNavListListeners }" />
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


