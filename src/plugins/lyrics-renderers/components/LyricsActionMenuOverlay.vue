<script setup lang="ts">
import LyricsActionMenu from './LyricsActionMenu.vue';

defineProps<{
  fontSize: number;
  isOpen: boolean;
  left: number;
  top: number;
}>();

defineEmits<{
  decreaseFontSize: [];
  increaseFontSize: [];
  openSettings: [];
}>();
</script>

<template>
  <Teleport to="body">
    <LyricsActionMenu
      v-if="isOpen"
      :font-size="fontSize"
      :left="left"
      :top="top"
      @decrease-font-size="$emit('decreaseFontSize')"
      @increase-font-size="$emit('increaseFontSize')"
      @open-settings="$emit('openSettings')"
    />
  </Teleport>
</template>
