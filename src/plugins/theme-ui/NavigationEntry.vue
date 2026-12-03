<script setup lang="ts">
import { Shirt } from '@lucide/vue';
import { t } from '../ui-language/i18n';
import type { Locale } from '../ui-language/types/locale';
import type { AppView } from '../navigation/composables/useLibraryNavigation';
import SidebarAccountActionButton from '../account-bar/SidebarAccountActionButton.vue';

defineProps<{ activeView: AppView; locale: Locale }>();
const emit = defineEmits<{ openTheme: [] }>();
</script>

<template>
  <SidebarAccountActionButton :active="activeView === 'themes'" :label="t(locale, 'themes')" @action="emit('openTheme')">
    <template #icon><Shirt :size="18" /></template>
  </SidebarAccountActionButton>
</template>
