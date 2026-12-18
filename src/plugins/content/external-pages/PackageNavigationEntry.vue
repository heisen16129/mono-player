<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { AudioLines, Plug } from '@lucide/vue';
import { usePluginContext } from '../../remote-client/vue';
import SidebarMainNavLink from '../../navigation-menu/SidebarMainNavLink.vue';

const props = defineProps<{ pluginId: string; label: string; collapsed?: boolean; iconWebp?: string; iconGlyph?: string }>();
const icon = computed(() => props.iconWebp ? 'data:image/webp;base64,' + props.iconWebp : '');
const failedIcon = ref('');
const layout = usePluginContext()['mono.layout'];
const snapshot = shallowRef(layout.getSnapshot());
onScopeDispose(layout.subscribe(() => { snapshot.value = layout.getSnapshot(); }));
</script>

<template>
  <SidebarMainNavLink :collapsed="collapsed" :href="`#package:${pluginId}`"
    :is-active="snapshot.panelId === `package:${pluginId}`" :title="label"
    @navigate="layout.selectPanel(`package:${pluginId}`)">
    <template #icon>
      <AudioLines v-if="iconGlyph === 'audio-lines'" :size="22" aria-hidden="true" />
      <img v-else-if="iconGlyph !== 'plug' && icon && icon !== failedIcon" class="package-icon" :src="icon" alt="" @error="failedIcon = icon">
      <Plug v-else :size="22" aria-hidden="true" />
    </template>
  </SidebarMainNavLink>
</template>

<style scoped>
.package-icon { width: 22px; height: 22px; border-radius: 5px; object-fit: contain; }
</style>
