<script setup lang="ts">
import { onScopeDispose, ref } from 'vue';
import { useBaseDialog } from '../../base-dialog/vue';
import { usePluginContext } from '../../remote-client/vue';
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
import { PACKAGE_PAGE_DIALOG_SERVICE } from './pageDialogService';

defineOptions({ inheritAttrs: false });
const dialog = usePluginContext()[PACKAGE_PAGE_DIALOG_SERVICE];
const BaseDialog = useBaseDialog();
const page = ref<InstanceType<typeof PluginPackagePage>>();
const active = dialog.active;
const closing = dialog.closing;

function close() {
  const owner = active.value?.owner;
  if (owner) void dialog.closePageDialog(owner, () => page.value?.close());
}
onScopeDispose(close);
</script>

<template>
  <Teleport to="body">
    <BaseDialog v-if="active" :key="active.owner" class="use-app-theme" :title="active.label" :label="active.label"
      :close-label="`关闭${active.label}`" :close-disabled="closing" :z-index="160"
      width="min(980px, calc(100vw - 32px))" max-height="calc(100vh - 40px)"
      @close="close">
      <div class="package-dialog-body">
        <PluginPackagePage ref="page" require-presentation hide-loading
          :plugin-id="active.pluginId" :expected-revision="active.expectedRevision" />
      </div>
    </BaseDialog>
  </Teleport>
</template>

<style scoped>
.package-dialog-body { height: min(680px, calc(100vh - 112px)); min-height: 0; }
</style>
