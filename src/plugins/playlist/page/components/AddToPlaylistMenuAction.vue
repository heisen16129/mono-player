<script setup lang="ts">
import { usePlaylistMenuActions } from '../useMenuActions';
const { add: runAction } = usePlaylistMenuActions();
import { ListPlus } from '@lucide/vue';
import { uiText } from '../../../ui-language/uiText';
import type { Track } from '../../../../types/music';

defineProps<{ track: Track | null }>();
</script>

<template>
  <button v-if="track" type="button" role="menuitem" :disabled="!track.path" @click="runAction(track)">
    <ListPlus :size="16" />
    {{ uiText('添加到歌单') }}
  </button>
</template>
