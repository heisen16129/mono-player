<script setup lang="ts">
import { Music2 } from '@lucide/vue';
import SidebarMainNavLink from '../navigation-menu/SidebarMainNavLink.vue';
import { t } from '../ui-language/i18n';
import type { SidebarMainNavLinksProps } from '../navigation-menu/types/sidebar';
defineProps<SidebarMainNavLinksProps>();
defineEmits<{ openLibrary: [] }>();
</script>

<template>
  <SidebarMainNavLink :collapsed="collapsed" href="#library"
    :is-active="activeView === 'artists' || activeView === 'downloads' || (activeView === 'library' && activeCollection === 'all' && !activePlaylistId)"
    :title="t(locale, 'musicLibrary')" @navigate="$emit('openLibrary')">
    <template #icon><Music2 :size="22" /></template>
  </SidebarMainNavLink>
</template>
