<script setup lang="ts">
import { RefreshCw } from '@lucide/vue';
import { settingsText } from '../../ui-language/settingsText';
defineProps<{
  label: string;
  loading: boolean;
}>();

const emit = defineEmits<{
  refresh: [];
}>();
</script>

<template>
  <button class="secondary-button settings-action" type="button" :disabled="loading" @click="emit('refresh')">
    <RefreshCw :size="14" :class="{ 'settings-action-spinning': loading }" aria-hidden="true" />
    {{ loading ? settingsText('refreshing') : label }}
  </button>
</template>
