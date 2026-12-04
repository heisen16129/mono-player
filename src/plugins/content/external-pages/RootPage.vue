<script setup lang="ts">
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
import { nextTick, onScopeDispose, ref } from 'vue';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ pluginId: string; expectedRevision: string; restoreInterface: () => void }>();
const page = ref<InstanceType<typeof PluginPackagePage>>();
const restoring = ref(false);
const error = ref('');
let disposed = false;
onScopeDispose(() => { disposed = true; });
async function restore() {
  if (restoring.value) return;
  restoring.value = true;
  error.value = '';
  try {
    // Release the fullscreen instance before the default layout reopens this package.
    await page.value?.close();
    await nextTick();
    if (disposed) return;
    props.restoreInterface();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '插件页面关闭失败，请重试。';
    restoring.value = false;
  }
}
</script>

<template>
  <main class="external-interface">
    <PluginPackagePage ref="page" :plugin-id="pluginId" :expected-revision="expectedRevision" @failed="restore" />
    <button class="restore-interface" :disabled="restoring" @click="restore">{{ restoring ? '正在恢复…' : '恢复默认界面' }}</button>
    <p v-if="error" class="restore-error" role="alert">{{ error }}</p>
  </main>
</template>

<style scoped>
.external-interface { position: relative; height: 100vh; overflow: hidden; }
.restore-interface { position: absolute; top: 8px; left: 8px; z-index: 100; padding: 7px 12px; border: 1px solid #8886; border-radius: 20px; background: #211e1be6; color: #fff; font: var(--smw-font-control); cursor: pointer; }
.restore-error { position: absolute; top: 44px; left: 8px; z-index: 100; padding: 8px; background: #211e1be6; color: #fff; }
</style>
