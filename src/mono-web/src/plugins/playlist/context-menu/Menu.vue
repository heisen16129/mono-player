<script setup lang="ts">
import type { PlaylistContextMenuProps } from './types/menu';
import type {} from '../../base-context-menu';
import { usePluginContext } from '../../remote-client/vue';
import { SlotOutlet } from '../../ui-slots/renderer';
const BaseContextMenu = usePluginContext()['mono.base-context-menu'].component;
defineProps<PlaylistContextMenuProps>();
</script>
<template>
  <BaseContextMenu :x="menu.x" :y="menu.y" min-width="168px" :z-index="140">
    <SlotOutlet name="playlist.menu.actions" :slot-props="{ playlist: menu.playlist, locale }" />
  </BaseContextMenu>
</template>
