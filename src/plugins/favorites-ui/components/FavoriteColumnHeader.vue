<script setup lang="ts">
import { Heart } from '@lucide/vue';
defineProps<{ showFavoriteAction?: boolean }>();
</script>

<template>
  <Heart v-if="showFavoriteAction !== false" :size="17" />
</template>
