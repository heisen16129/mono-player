<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import type { PrimarySidebarProps, SidebarNavProps } from '../types/sidebar';
import { useSlotOutlet } from '../../ui-slots/renderer';
const AccountBar = useSlotOutlet();
import SidebarNav from './SidebarNav.vue';


const props = defineProps<PrimarySidebarProps>();


const sidebarNavProps = computed<SidebarNavProps>(() => ({
  activeCollection: props.activeCollection,
  activeLibraryFilter: props.activeLibraryFilter,
  activePlaylistId: props.activePlaylistId,
  activeView: props.activeView,
  collapsed: props.collapsed,
  locale: readSetting('locale'),
  playlists: props.playlists,
}));

</script>

<template>
  <aside class="primary-sidebar" :class="{ collapsed }">
    <AccountBar name="navigation.brand" :slot-props="{ collapsed, locale: readSetting('locale') }" />

    <SidebarNav
      v-bind="sidebarNavProps"
    />

    <AccountBar
      name="navigation.account"
      :slot-props="{
        activeView, collapsed, locale: readSetting('locale'),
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
  padding: 16px 8px var(--smw-collapsed-nav-bottom, 18px) var(--smw-collapsed-nav-left, 10px);
}

</style>
