<script setup lang="ts">
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
defineOptions({ inheritAttrs: false });
defineProps<{ pluginId: string; expectedRevision: string; homeLayoutUnavailable?: boolean }>();
</script>

<template>
  <div class="external-page content-page">
    <p v-if="homeLayoutUnavailable" class="home-layout-note">此版本只支持预览。要用作主页，请安装支持新主页格式的版本。</p>
    <PluginPackagePage require-presentation class="page-body" :key="`${pluginId}:${expectedRevision}`" :plugin-id="pluginId" :expected-revision="expectedRevision" />
  </div>
</template>

<style scoped>
.external-page { height: 100%; display: flex; flex-direction: column; min-height: 0; }
.home-layout-note { margin: 6px 12px; font-size: 12px; }
.page-body { flex: 1; min-height: 0; }
</style>
