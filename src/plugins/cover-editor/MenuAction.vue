<script setup lang="ts">
import { uiText } from '../ui-language/uiText';
import { ImagePlus } from '@lucide/vue';
import type { Track } from '../../types/music';
defineProps<{ track: Track; canChangeCover: boolean; changeCover: (track: Track) => void }>();
</script>
<template>
  <button type="button" role="menuitem" v-if="canChangeCover" :disabled="!track.path" @click="changeCover(track)">
    <ImagePlus :size="16" />{{ uiText('更换封面') }}
  </button>
</template>
