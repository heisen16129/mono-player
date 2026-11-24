<script setup lang="ts">
import { ScanLine } from '@lucide/vue';
import { t } from '../../i18n';
import type { Locale } from '../../types/music';
defineProps<{ locale: Locale }>();
defineEmits<{ openScanDialog: [] }>();
</script>

<template>
  <div class="section-heading">
    <span>{{ t(locale, 'localFolders') }}</span>
    <button class="icon-button" type="button" :title="t(locale, 'scanLocalMusic')" :aria-label="t(locale, 'scanLocalMusic')" @click="$emit('openScanDialog')">
      <ScanLine :size="17" />
    </button>
  </div>
</template>

<style scoped>
.section-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--smw-text-secondary); font-size: 13px; }
</style>
