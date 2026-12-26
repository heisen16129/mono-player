<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
defineProps<{ id: string; label: string; englishLabel: string; activeTab: string; selectTab: (id: string) => void }>();
</script>

<template>
  <button type="button" role="tab" :id="'appearance-tab-' + id" :aria-selected="activeTab === id"
    :tabindex="activeTab === id ? 0 : -1" aria-controls="appearance-panel" @click="selectTab(id)">
    {{ readSetting('locale') === 'en-US' ? englishLabel : label }}
  </button>
</template>

<style scoped>
button { border: 0; border-bottom: 2px solid transparent; padding: 8px 12px; color: var(--smw-text-secondary); background: transparent; cursor: pointer; font: var(--smw-font-control); }
button:hover { color: var(--smw-text-primary); background: var(--smw-bg-hover); }
button[aria-selected=true] { color: var(--smw-text-primary); border-bottom-color: var(--smw-button-primary); }
button:focus-visible { outline: 2px solid var(--smw-text-primary); outline-offset: -2px; }
</style>
