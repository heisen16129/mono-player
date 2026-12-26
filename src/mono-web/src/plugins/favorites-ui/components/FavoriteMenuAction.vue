<script setup lang="ts">
import { computed } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { useFavoriteActions } from '../useActions';
import type { Track } from '../../../types/music';
const { add: runAction } = useFavoriteActions();
import { Heart } from '@lucide/vue';
import { uiText } from '../../ui-language/uiText';

const props = defineProps<{ track: Track }>();
const player = usePlayerStore();
const isFavorite = computed(() => player.isFavorite(props.track));
</script>

<template>
  <button type="button" role="menuitem" :disabled="isFavorite" @click="runAction(track)">
    <Heart :size="16" />
    {{ isFavorite ? uiText('已收藏') : uiText('添加到收藏') }}
  </button>
</template>
