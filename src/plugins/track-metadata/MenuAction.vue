<script setup lang="ts">
import { uiText } from '../ui-language/uiText';
import { PencilLine } from '@lucide/vue';
import type { Track } from '../../types/music';
defineProps<{ track: Track; canEditMetadata: boolean; editMetadata: (track: Track) => void }>();
</script>
<template>
  <button type="button" role="menuitem" v-if="canEditMetadata" :disabled="!track.path" @click="editMetadata(track)">
    <PencilLine :size="16" />{{ uiText('更改元数据') }}
  </button>
</template>
