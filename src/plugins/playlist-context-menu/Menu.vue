<script setup lang="ts">
import { uiText } from '../ui-language/uiText';
import { Pencil, Trash2 } from '@lucide/vue';
import type { PlaylistContextMenuEmits, PlaylistContextMenuProps } from '../../types/appContextMenus';
import type {} from '../base-context-menu';
import { usePluginContext } from '../remote-client/vue';
const BaseContextMenu = usePluginContext()['mono.base-context-menu'].component;

defineProps<PlaylistContextMenuProps>();

defineEmits<PlaylistContextMenuEmits>();
</script>

<template>
  <BaseContextMenu :x="menu.x" :y="menu.y" min-width="168px" :z-index="140">
    <button type="button" role="menuitem" @click="$emit('rename', menu.playlist)">
      <Pencil :size="16" />
      {{ uiText('重命名歌单') }}
    </button>
    <button type="button" role="menuitem" @click="$emit('delete', menu.playlist)">
      <Trash2 :size="16" />
      {{ uiText('删除歌单') }}
    </button>
  </BaseContextMenu>
</template>
