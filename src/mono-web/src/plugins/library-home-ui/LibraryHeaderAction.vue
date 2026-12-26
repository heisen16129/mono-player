<script setup lang="ts">
import { Music2 } from '@lucide/vue';
import { t } from '../ui-language/i18n';
import type { Locale } from '../ui-language/types/locale';
defineProps<{ locale: Locale }>();
defineEmits<{ openAll: [] }>();
</script>
<template>
  <button class="icon-button" type="button" :title="t(locale, 'allSongs')" :aria-label="t(locale, 'allSongs')" @click="$emit('openAll')"><Music2 :size="18" /></button>
</template>
<style scoped>
.icon-button { width: 28px; height: 28px; }
</style>
