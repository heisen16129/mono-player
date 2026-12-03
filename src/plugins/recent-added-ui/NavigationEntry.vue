<script setup lang="ts">
import { Clock3 } from '@lucide/vue';
import { songCount, t } from '../ui-language/i18n';
defineProps<{ locale: string; recentAddedCount: number; recentAddedSelected: boolean; onOpenRecentAdded: () => void }>();
</script>

<template>
  <button class="quick-row" :class="{ selected: recentAddedSelected }" type="button" @click="onOpenRecentAdded">
    <span class="quick-icon"><Clock3 :size="19" /></span>
    <span class="quick-copy"><strong>{{ t(locale, 'recentAdded') }}</strong><small>{{ songCount(locale, recentAddedCount) }}</small></span>
  </button>
</template>

<style scoped>
.quick-row { display: grid; grid-template-columns: 58px minmax(0, 1fr); column-gap: 4px; align-items: center; height: 48px; padding: 0; box-sizing: border-box; border: 0; border-radius: 8px; background: transparent; color: var(--smw-text-body); font-family: inherit; cursor: pointer; text-align: left; transition: background-color 160ms ease, color 180ms ease; }
.quick-row:hover, .quick-row.selected { background: var(--smw-bg-selected); }
.quick-icon { display: grid; width: 58px; height: 48px; place-items: center; border-radius: 8px; }
.quick-copy { display: grid; gap: 2px; align-content: center; min-width: 0; }
.quick-row strong { font-size: 14px; font-weight: 520; line-height: 1.2; }
.quick-row small { color: var(--smw-text-secondary); font-size: 13px; line-height: 1.2; }
</style>
