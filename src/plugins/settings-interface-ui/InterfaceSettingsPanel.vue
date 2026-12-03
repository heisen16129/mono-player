<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { SlotOutlet } from '../ui-slots/renderer';

</script>

<template>
  <section class="settings-section">
    <h2>{{ settingsText('interface') }}</h2>
    <SlotOutlet name="settings.interface.extensions" />
  </section>
</template>

<style scoped>
.settings-section {
  display: grid;
  gap: 12px;
}
</style>
