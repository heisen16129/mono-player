<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import ShortcutSettingsPanel from './ShortcutSettingsPanel.vue';
</script>
<template><details class="shortcut-settings" open><summary>{{ settingsText('shortcuts') }}</summary><ShortcutSettingsPanel /></details></template>
<style scoped>
.shortcut-settings { min-width:0; padding:12px; border:1px solid var(--smw-border); border-radius:12px; background:var(--smw-bg-panel); }
summary { color:var(--smw-text-primary); font: var(--smw-font-section-title);  cursor:pointer; }
.shortcut-settings[open] > summary { margin-bottom:14px; }
.shortcut-settings :deep(.settings-section > h2) { display:none; }
</style>
