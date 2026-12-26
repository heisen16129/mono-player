<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
</script>
<template>
  <div class="sleep-timer-or">
    <span></span>
    <small>{{ uiText('或') }}</small>
    <span></span>
  </div>
</template>

<style scoped>
.sleep-timer-or {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 18px;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

.sleep-timer-or span {
  height: 1px;
  background: var(--smw-border-soft);
}

.sleep-timer-or small {
  font: var(--smw-font-caption);
}
</style>
