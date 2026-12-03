<script setup lang="ts">
import { Download } from '@lucide/vue';
defineProps<{ enableDownloadAction?: boolean }>();
</script>
<template>
  <Download v-if="enableDownloadAction" :size="17" />
</template>
