<script setup lang="ts">
defineOptions({ inheritAttrs: false });
import { Pencil, Trash2 } from '@lucide/vue';
import { uiText } from '../../../ui-language/uiText';
import type { UserPlaylist } from '../../../../types/music';
import { usePlaylistMenuActions } from '../useMenuActions';
const props = defineProps<{ playlist: UserPlaylist; action: 'rename' | 'delete' }>();
const { rename, deletePlaylist } = usePlaylistMenuActions();
function run() { if (props.action === 'rename') rename(props.playlist); else void deletePlaylist(props.playlist); }
</script>
<template>
  <button type="button" role="menuitem" @click="run">
    <Pencil v-if="action === 'rename'" :size="16" /><Trash2 v-else :size="16" />
    {{ action === 'rename' ? uiText('重命名歌单') : uiText('删除歌单') }}
  </button>
</template>
