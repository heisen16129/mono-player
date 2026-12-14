<script setup lang="ts">
import { Plug } from '@lucide/vue';
import { computed, ref } from 'vue';
import type { PluginManifest } from '../../../../packages/plugin-contracts/src';

const props = defineProps<{ manifest: Pick<PluginManifest, 'iconWebp'> }>();
const icon = computed(() => props.manifest.iconWebp ? 'data:image/webp;base64,' + props.manifest.iconWebp : '');
const failedIcon = ref('');
</script>

<template>
  <span class="plugin-card-icon" aria-hidden="true">
    <img v-if="icon && icon !== failedIcon" :src="icon" alt="" @error="failedIcon = icon">
    <Plug v-else :size="19" />
  </span>
</template>

<style scoped>
.plugin-card-icon {
  flex: 0 0 34px; height: 34px; display: grid; place-items: center; border-radius: 7px; overflow: hidden;
  border: 1px solid var(--smw-border-soft, var(--smw-border)); color: var(--smw-icon-muted, var(--smw-text-secondary));
  background: var(--smw-bg-panel);
}
img { width: 100%; height: 100%; object-fit: contain; }
</style>
