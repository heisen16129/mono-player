<script setup lang="ts">
import type { SidebarMainNavLinksEmits, SidebarMainNavLinksProps } from '../../../types/sidebar';
import { SlotOutlet } from '../../ui-renderer/renderer';

defineProps<SidebarMainNavLinksProps>();

const emit = defineEmits<SidebarMainNavLinksEmits>();
</script>

<template>
  <div class="main-nav-links" :class="{ 'is-collapsed': collapsed }">
    <SlotOutlet name="mono.navigation-menu" :slot-props="{
      ...$props,
      onOpenDiscover: () => emit('openDiscover'),
      onOpenLibrary: () => emit('openLibrary'),
      onOpenPlugins: () => emit('openPlugins'),
    }" />
  </div>
</template>

<style scoped>
.main-nav-links {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
</style>
