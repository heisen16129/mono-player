<script setup lang="ts">
import { useNavigationState } from '../../../navigation/useState';
import { usePlaylistMenuActions } from '../useMenuActions';
import type { Track } from '../../../../types/music';
const { remove: runAction } = usePlaylistMenuActions();
import { Trash2 } from '@lucide/vue';
import { uiText } from '../../../ui-language/uiText';

defineProps<{ track: Track }>();
const { activePlaylistId } = useNavigationState();
</script>

<template>
  <button v-if="activePlaylistId" type="button" role="menuitem" @click="runAction(track, activePlaylistId)">
    <Trash2 :size="16" />
    {{ uiText('从歌单内删除') }}
  </button>
</template>
