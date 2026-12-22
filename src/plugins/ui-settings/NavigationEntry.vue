<script setup lang="ts">
import { Settings } from '@lucide/vue';
import { t } from '../ui-language/i18n';
import type { Locale } from '../ui-language/types/locale';
import type { AppView } from '../navigation/composables/useLibraryNavigation';
import SidebarAccountActionButton from '../account-bar/SidebarAccountActionButton.vue';

defineProps<{ activeView: AppView; locale: Locale; open: () => void }>();
</script>

<template>
  <SidebarAccountActionButton :active="activeView === 'settings'" :label="t(locale, 'settings')" @action="open()">
    <template #icon><Settings :size="18" /></template>
  </SidebarAccountActionButton>
</template>
