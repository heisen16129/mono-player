<script setup lang="ts">
import { UserRound } from '@lucide/vue';
import { t } from '../ui-language/i18n';
import type { Locale } from '../ui-language/types/locale';
defineProps<{ locale: Locale }>();
defineEmits<{ openArtists: [] }>();
</script>
<template>
  <button class="icon-button" type="button" :title="t(locale, 'artists')" :aria-label="t(locale, 'artists')" @click="$emit('openArtists')"><UserRound :size="18" /></button>
</template>
<style scoped>
.icon-button { width: 28px; height: 28px; }
</style>
