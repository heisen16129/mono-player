<script setup lang="ts">
import { computed } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import type { PrimarySidebarEmits, PrimarySidebarProps, SidebarNavListeners, SidebarNavProps } from '../../../types/sidebar';
import { useSlotOutlet } from '../../ui-renderer/renderer';
const AccountBar = useSlotOutlet();
import SidebarNav from './SidebarNav.vue';

const player = usePlayerStore();

const props = defineProps<PrimarySidebarProps>();

const emit = defineEmits<PrimarySidebarEmits>();

const sidebarNavProps = computed<SidebarNavProps>(() => ({
  activeCollection: props.activeCollection,
  activeLibraryFilter: props.activeLibraryFilter,
  activePlaylistId: props.activePlaylistId,
  activeView: props.activeView,
  collapsed: props.collapsed,
  hasMusicSourcePlugin: props.hasMusicSourcePlugin,
  locale: player.settings.locale,
  playlists: props.playlists,
  showDownloads: props.showDownloads,
}));

const sidebarNavListeners: SidebarNavListeners = {
  onCreatePlaylist: () => emit('createPlaylist'),
  onOpenArtists: () => emit('openArtists'),
  onOpenDiscover: () => emit('openDiscover'),
  onOpenDownloads: () => emit('openDownloads'),
  onOpenFavorites: () => emit('openFavorites'),
  onOpenLibrary: () => emit('openLibrary'),
  onOpenPlaylist: (...args) => emit('openPlaylist', ...args),
  onOpenPlaylistMenu: (...args) => emit('openPlaylistMenu', ...args),
  onOpenPlugins: () => emit('openPlugins'),
  onOpenRecentAdded: () => emit('openRecentAdded'),
  onOpenRecentPlayed: () => emit('openRecentPlayed'),
};

</script>

<template>
  <aside class="primary-sidebar" :class="{ collapsed }">
    <AccountBar name="navigation.brand" :slot-props="{ collapsed, locale: player.settings.locale, onToggleCollapsed: () => emit('toggleCollapsed') }" />

    <SidebarNav
      v-bind="{ ...sidebarNavProps, ...sidebarNavListeners }"
    />

    <AccountBar
      name="navigation.account"
      :slot-props="{
        activeView, collapsed, locale: player.settings.locale,
        onOpenSettings: () => emit('openSettings'),
        onOpenTheme: () => emit('openTheme'),
      }"
    />
  </aside>
</template>

<style scoped>
.primary-sidebar {
  height: 100%;
  min-height: 0;
  border-right: 1px solid var(--smw-border);
}

.primary-sidebar {
  box-sizing: border-box;
  --sidebar-nav-item-width: 100%;
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 16px 16px 18px 10px;
  overflow: hidden;
  background: var(--smw-bg-sidebar);
}

.primary-sidebar.collapsed {
  overflow: visible;
  padding: 16px 8px 18px 10px;
}

</style>
