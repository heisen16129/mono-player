<script setup lang="ts">
import { t } from "../ui-language/i18n";
import { Search } from '@lucide/vue';
import SidebarMainNavLink from '../navigation-menu/SidebarMainNavLink.vue';
import type { SidebarMainNavLinksProps } from '../navigation-menu/types/sidebar';
defineProps<SidebarMainNavLinksProps>();
defineEmits<{ openDiscover: [] }>();
</script>

<template>
  <SidebarMainNavLink :collapsed="collapsed" href="#discover"
    :is-active="activeView === 'discover'" :title="t(locale, 'discoverMusic')" @navigate="$emit('openDiscover')">
    <template #icon><Search :size="22" /></template>
  </SidebarMainNavLink>
</template>
