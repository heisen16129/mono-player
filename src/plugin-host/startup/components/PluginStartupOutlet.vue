<script setup lang="ts">
import { onScopeDispose, shallowRef, type Component } from 'vue';
import { builtinPluginHost } from '../../../services/builtinPluginHost';
import { createStartupSession } from '../session';
import PluginSurfaceBoundary from '../../ui/components/PluginSurfaceBoundary.vue';

const component = shallowRef<Component>();
const failed = shallowRef(false);
let disposed = false;
const session = createStartupSession(builtinPluginHost);
void session.ready.then(page => {
  if (!disposed) component.value = page;
}, () => {
  if (!disposed) failed.value = true;
});
onScopeDispose(() => {
  disposed = true;
  void session.dispose().catch(() => console.warn('Startup plugin cleanup failed'));
});
</script>

<template>
  <div class="startup-host-overlay">
  <PluginSurfaceBoundary :reset-key="component">
  <template #fallback>
    <div class="startup-host-placeholder" role="status">启动页面暂不可用，正在加载 Mono…</div>
  </template>
  <component :is="component" v-if="component" />
  <div v-else class="startup-host-placeholder" role="status" aria-live="polite">
    <span v-if="failed">启动页面暂不可用，正在加载 Mono…</span>
  </div>
  </PluginSurfaceBoundary>
  </div>
</template>

<style scoped>
.startup-host-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: var(--smw-bg-canvas);
}
.startup-host-placeholder {
  grid-row: 1 / 3;
  display: grid;
  place-content: center;
  min-height: 100vh;
  background: var(--smw-bg-canvas);
}
</style>
