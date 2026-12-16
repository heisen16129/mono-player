<script setup lang="ts">
import { ref } from 'vue';
import { Plug, Speaker } from '@lucide/vue';
import { useBaseDialog } from '../../base-dialog/vue';
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';

defineProps<{ pluginId: string; expectedRevision: string; label: string; icon?: string }>();
const BaseDialog = useBaseDialog();
const page = ref<InstanceType<typeof PluginPackagePage>>();
const open = ref(false);
const closing = ref(false);

async function close() {
  if (closing.value) return;
  closing.value = true;
  const cleanup = page.value?.close();
  open.value = false;
  try { await cleanup; }
  catch (error) { console.warn('Plugin page cleanup failed', error); }
  finally { closing.value = false; }
}
</script>

<template>
  <button class="icon-button" type="button" :title="label" :aria-label="label"
    aria-haspopup="dialog" :aria-expanded="open" :disabled="closing" @click="open = true">
    <component :is="icon === 'speaker' ? Speaker : Plug" :size="18" aria-hidden="true" />
  </button>
  <Teleport to="body">
    <BaseDialog v-if="open" class="use-app-theme" :title="label" :label="label"
      :close-label="`关闭${label}`" :close-disabled="closing" :z-index="160"
      width="min(980px, calc(100vw - 32px))" max-height="calc(100vh - 40px)"
      @close="close">
      <div class="package-dialog-body">
        <PluginPackagePage ref="page" require-presentation hide-loading :plugin-id="pluginId" :expected-revision="expectedRevision" />
      </div>
    </BaseDialog>
  </Teleport>
</template>

<style scoped>
.package-dialog-body { height: min(680px, calc(100vh - 112px)); min-height: 0; }
</style>
