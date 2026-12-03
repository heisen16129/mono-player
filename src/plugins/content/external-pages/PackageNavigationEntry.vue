<script setup lang="ts">
import { onScopeDispose, shallowRef } from 'vue';
import { Plug } from '@lucide/vue';
import { usePluginContext } from '../../remote-client/vue';
import SidebarMainNavLink from '../../navigation-menu/SidebarMainNavLink.vue';

defineProps<{ pluginId: string; label: string; collapsed?: boolean }>();
const layout = usePluginContext()['mono.layout'];
const snapshot = shallowRef(layout.getSnapshot());
onScopeDispose(layout.subscribe(() => { snapshot.value = layout.getSnapshot(); }));
</script>

<template>
  <SidebarMainNavLink :collapsed="collapsed" :href="`#package:${pluginId}`"
    :is-active="snapshot.panelId === `package:${pluginId}`" :title="label"
    @navigate="layout.selectPanel(`package:${pluginId}`)">
    <template #icon><Plug :size="22" /></template>
  </SidebarMainNavLink>
</template>
