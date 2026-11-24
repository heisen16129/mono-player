<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { SlotOutlet } from '../ui-renderer/renderer';

</script>

<template>
  <section class="settings-section">
    <h2>{{ settingsText('system') }}</h2>
    <SlotOutlet name="settings.system.extensions" />
  </section>
</template>

<style scoped>
.settings-section {
  display: grid;
  gap: 12px;
}

</style>
