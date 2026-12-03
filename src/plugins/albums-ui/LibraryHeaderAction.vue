<script setup lang="ts">
import { Disc3 } from '@lucide/vue';
import { t } from '../ui-language/i18n';
import type { Locale } from '../ui-language/types/locale';

defineProps<{ locale: Locale }>();
defineEmits<{ openAlbums: [] }>();
</script>

<template>
  <button class="icon-button" type="button" :title="t(locale, 'albums')" :aria-label="t(locale, 'albums')" @click="$emit('openAlbums')">
    <Disc3 :size="18" />
  </button>
</template>

<style scoped>
.icon-button { width: 28px; height: 28px; }
</style>
