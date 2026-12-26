<script setup lang="ts">
import type { SidebarMainNavLinksProps } from '../types/sidebar';
import { SlotOutlet } from '../../ui-slots/renderer';

defineProps<SidebarMainNavLinksProps>();


</script>

<template>
  <div class="main-nav-links" :class="{ 'is-collapsed': collapsed }">
    <SlotOutlet name="mono.navigation-menu" :slot-props="{
      ...$props,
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
