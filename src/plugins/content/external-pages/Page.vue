<script setup lang="ts">
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
import { nextTick, onScopeDispose, ref } from 'vue';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ pluginId: string; expectedRevision: string; useAsInterface?: () => void }>();
const page = ref<InstanceType<typeof PluginPackagePage>>();
const switching = ref(false);
const error = ref('');
const pageAttempt = ref(0);
let disposed = false;
onScopeDispose(() => { disposed = true; });
async function switchInterface() {
  if (switching.value) return;
  switching.value = true;
  error.value = '';
  try {
    await page.value?.close();
    await nextTick();
    if (disposed) return;
    props.useAsInterface?.();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '界面切换失败';
  } finally {
    await nextTick();
    // A rejected or reverted root switch must not leave the visible page closed forever.
    if (!disposed) {
      pageAttempt.value++;
      switching.value = false;
    }
  }
}
</script>

<template>
  <div class="external-page content-page">
    <button v-if="useAsInterface" class="use-interface" :disabled="switching" @click.stop="switchInterface">{{ switching ? '正在切换界面…' : '使用此插件替换整套界面' }}</button>
    <p v-if="error" role="alert">{{ error }}</p>
    <PluginPackagePage ref="page" class="page-body" :key="`${pluginId}:${expectedRevision}:${pageAttempt}`" :plugin-id="pluginId" :expected-revision="expectedRevision" />
  </div>
</template>

<style scoped>
.external-page { height: 100%; display: flex; flex-direction: column; min-height: 0; }
.use-interface { align-self: flex-end; margin: 6px 12px; padding: 6px 12px; font: var(--smw-font-control); cursor: pointer; }
.page-body { flex: 1; min-height: 0; }
</style>
