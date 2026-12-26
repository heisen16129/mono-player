<script setup lang="ts">
import { ref, watch } from 'vue';
const props = defineProps<{ url: string }>();
const failed = ref(false);
watch(() => props.url, () => { failed.value = false; });
</script>

<template>
  <span class="wallpaper-resource-preview">
    <img v-if="url && !failed" :src="url" alt="" loading="lazy" @error="failed = true" />
    <span v-else>WE</span>
  </span>
</template>

<style scoped>
.wallpaper-resource-preview { display: grid; place-items: center; width: 100%; height: 100%; min-height: 1px; }
img { width: 100%; height: 100%; object-fit: cover; }
</style>
