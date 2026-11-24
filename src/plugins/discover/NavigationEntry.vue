<script setup lang="ts">
import { t } from "../../i18n";
import { Search } from '@lucide/vue';
import SidebarMainNavLink from '../navigation-menu/SidebarMainNavLink.vue';
import type { SidebarMainNavLinksProps } from '../../types/sidebar';
defineProps<SidebarMainNavLinksProps>();
defineEmits<{ openDiscover: [] }>();
</script>

<template>
  <SidebarMainNavLink v-if="hasMusicSourcePlugin" :collapsed="collapsed" href="#discover"
    :is-active="activeView === 'discover'" :title="t(locale, 'discoverMusic')" @navigate="$emit('openDiscover')">
    <template #icon><Search :size="22" /></template>
  </SidebarMainNavLink>
</template>
