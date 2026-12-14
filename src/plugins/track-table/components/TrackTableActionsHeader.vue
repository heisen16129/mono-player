<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import { SlotOutlet } from '../../ui-slots/renderer';

defineProps<{
  enableDownloadAction?: boolean;
  hideActionHeader?: boolean;
  showFavoriteAction?: boolean;
}>();
</script>

<template>
  <span class="track-actions-head">
    <template v-if="!hideActionHeader">
      {{ uiText('操作') }}
      <SlotOutlet name="track-table.header.actions" :slot-props="{ showFavoriteAction, enableDownloadAction }" />
    </template>
  </span>
</template>

<style scoped>
.track-actions-head {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
</style>
