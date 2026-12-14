<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue';
import { onMounted, ref, useId, watch } from 'vue';
import { settingsText } from '../../ui-language/settingsText';
import PluginCardIcon from './PluginCardIcon.vue';

const props = defineProps<{
  plugin: { name: string; author?: string; version: string; iconWebp?: string };
  tabs: readonly { id: string; label: string }[];
  activeTab: string;
  backLabel: string;
}>();
const emit = defineEmits<{ back: []; select: [id: string] }>();
const titleId = useId();
const back = ref<HTMLButtonElement>();
const detailScroll = ref<HTMLElement>();
watch(() => props.activeTab, () => { if (detailScroll.value) detailScroll.value.scrollTop = 0; }, { flush: 'post' });
onMounted(() => back.value?.focus({ preventScroll: true }));
</script>

<template>
  <section class="plugin-detail" :aria-labelledby="titleId">
    <button ref="back" class="back-button" type="button" @click="emit('back')">
      <ArrowLeft :size="17" aria-hidden="true" />{{ backLabel }}
    </button>
    <header class="plugin-detail-header">
      <PluginCardIcon :manifest="plugin" />
      <div class="plugin-detail-title">
        <h1 :id="titleId">{{ plugin.name }}</h1>
        <div class="plugin-detail-meta">
          <span v-if="plugin.author">{{ plugin.author }}</span>
          <span>v{{ plugin.version }}</span>
        </div>
      </div>
      <slot name="action" />
    </header>
    <nav class="plugin-detail-nav" :aria-label="settingsText('ui.plugins.detail.tabs')">
      <button v-for="tab in tabs" :key="tab.id" type="button" :aria-current="activeTab === tab.id ? 'page' : undefined"
        @click="emit('select', tab.id)">{{ tab.label }}</button>
    </nav>
    <div ref="detailScroll" class="plugin-detail-scroll" role="region" tabindex="0"
      :aria-label="tabs.find(tab => tab.id === activeTab)?.label">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.plugin-detail { min-height: 0; flex: 1 1 0; display: grid; grid-template-rows: auto auto auto minmax(0, 1fr); gap: 18px; }
.plugin-detail-header, .plugin-detail-nav { width: 100%; }
.plugin-detail-scroll {
  min-height: 0; overflow: auto; overscroll-behavior: contain;
  margin-inline: calc(0px - var(--content-page-inline-padding, 0px));
  padding-inline: var(--content-page-inline-padding, 0px);
  padding-block-end: 24px;
}
.plugin-detail-scroll:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: -2px; }
.back-button, .plugin-detail-nav button {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 10px; border: 0;
  border-radius: 6px; color: var(--smw-text-primary); background: transparent;
  font: var(--smw-font-control); cursor: pointer;
}
.back-button { justify-self: start; }
.back-button:hover, .plugin-detail-nav button:hover { background: var(--smw-bg-selected); }
button:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
.plugin-detail-header { display: flex; align-items: center; gap: 14px; padding: 0 4px; }
.plugin-detail-title { flex: 1; min-width: 0; }
h1 { margin: 0; font: var(--smw-font-page-title); overflow-wrap: anywhere; }
.plugin-detail-meta { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 6px; color: var(--smw-text-secondary); font: var(--smw-font-caption); }
.plugin-detail-nav { display: flex; gap: 8px; flex-wrap: wrap; padding-bottom: 6px; border-bottom: 1px solid var(--smw-border); }
.plugin-detail-nav button[aria-current] { color: var(--smw-text-primary); background: var(--smw-bg-selected); }
</style>

<style>
.plugin-detail .plugin-detail-panel { min-width: 0; background: color-mix(in srgb, var(--smw-bg-panel) 56%, transparent); border: 1px solid var(--smw-border-soft, var(--smw-border)); border-radius: 9px; color: var(--smw-text-body); }
.plugin-detail .plugin-detail-panel > p, .plugin-detail .plugin-detail-panel > dl {
  margin: 0; padding: 16px; font: var(--smw-font-body); overflow-wrap: anywhere;
}
.plugin-detail .plugin-detail-panel > dl {
  display: grid; grid-template-columns: minmax(90px, auto) minmax(0, 1fr); gap: 14px;
}
.plugin-detail .plugin-detail-panel > dl dt { color: var(--smw-text-secondary); }
.plugin-detail .plugin-detail-panel > dl dd { margin: 0; }
.plugin-detail .plugin-detail-panel > table { width: 100%; border-collapse: collapse; font: var(--smw-font-control); text-align: start; }
.plugin-detail .plugin-detail-panel > table :is(th, td) { padding: 11px 14px; text-align: start; }
.plugin-detail .plugin-detail-panel > table :is(td, thead th:not(:first-child)) { white-space: nowrap; }
.plugin-detail .plugin-detail-panel > table tbody tr { border-top: 1px solid var(--smw-border-soft, var(--smw-border)); }
.plugin-detail .plugin-detail-panel > table tbody th { font-weight: normal; overflow-wrap: anywhere; }
.plugin-detail .plugin-detail-panel > table tbody code { display: block; color: var(--smw-text-secondary); }
</style>
