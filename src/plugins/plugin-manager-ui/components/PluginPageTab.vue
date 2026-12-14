<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
defineProps<{ id: string; labelKey: string; activeTab: string; selectTab: (id: string) => void }>();
</script>

<template>
  <button type="button" class="plugin-page-tab" role="tab" :id="'plugins-tab-' + id"
    :aria-selected="activeTab === id" :tabindex="activeTab === id ? 0 : -1"
    :aria-controls="'plugins-panel-' + id" @click="selectTab(id)">
    {{ settingsText(labelKey) }}
  </button>
</template>
