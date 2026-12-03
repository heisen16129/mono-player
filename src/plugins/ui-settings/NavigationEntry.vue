<script setup lang="ts">
import { Settings } from '@lucide/vue';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import { t } from '../ui-language/i18n';
import type { Locale } from '../ui-language/types/locale';
import type { AppView } from '../navigation/composables/useLibraryNavigation';
import SidebarAccountActionButton from '../account-bar/SidebarAccountActionButton.vue';

defineProps<{ activeView: AppView; locale: Locale; navigation: NavigationService }>();
</script>

<template>
  <SidebarAccountActionButton :active="activeView === 'settings'" :label="t(locale, 'settings')" @action="navigation.openSettingsView()">
    <template #icon><Settings :size="18" /></template>
  </SidebarAccountActionButton>
</template>
