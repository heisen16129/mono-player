<script setup lang="ts">
import { t } from "../ui-language/i18n";
import { Plug } from '@lucide/vue';
import SidebarMainNavLink from '../navigation-menu/SidebarMainNavLink.vue';
import type { SidebarMainNavLinksProps } from '../navigation-menu/types/sidebar';
defineProps<SidebarMainNavLinksProps>();
defineEmits<{ openPlugins: [] }>();
</script>

<template>
  <SidebarMainNavLink :collapsed="collapsed" href="#plugins"
    :is-active="activeView === 'plugins'" :title="t(locale, 'pluginManager')" @navigate="$emit('openPlugins')">
    <template #icon><Plug :size="22" /></template>
  </SidebarMainNavLink>
</template>
