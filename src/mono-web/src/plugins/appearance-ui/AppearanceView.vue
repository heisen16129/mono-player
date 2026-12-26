<script setup lang="ts">
import { ref, watch } from 'vue';
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { SlotOutlet, useOwnedListSlot } from '../ui-slots/renderer';
import ThemeHeader from '../theme-ui/components/ThemeHeader.vue';

const props = defineProps<{ requestedTab?: { id: string } }>();
const selected = ref('theme');
const entries = useOwnedListSlot('appearance.tabs');
let pendingTab: string | undefined;
watch([entries, () => props.requestedTab], ([current, request], previous) => {
  if (request !== previous?.[1]) pendingTab = request?.id;
  const ids = current.map(entry => entry.bindings.id).filter((id): id is string => typeof id === 'string');
  if (pendingTab !== undefined && ids.includes(pendingTab)) {
    selected.value = pendingTab;
    pendingTab = undefined;
  } else if (!ids.includes(selected.value)) {
    selected.value = ids.includes('theme') ? 'theme' : ids[0] ?? '';
  }
}, { immediate: true });
const select = (id: string) => {
  if (entries.value.some(entry => entry.bindings.id === id)) {
    pendingTab = undefined;
    selected.value = id;
  }
};
function keyboard(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault();
  tabs[next]?.click();
  tabs[next]?.focus();
}
</script>

<template>
  <section class="theme-view content-page">
    <ThemeHeader :title="readSetting('locale') === 'en-US' ? 'Appearance' : '外观'" />
    <nav class="appearance-tabs" role="tablist" :aria-label="readSetting('locale') === 'en-US' ? 'Appearance' : '外观'" @keydown="keyboard">
      <SlotOutlet name="appearance.tabs" :slot-props="{ activeTab: selected, selectTab: select }" />
    </nav>
    <section v-if="selected" id="appearance-panel" role="tabpanel" :aria-labelledby="'appearance-tab-' + selected">
      <SlotOutlet name="appearance.tab" :entry-key="selected" />
    </section>
  </section>
</template>

<style scoped>
.theme-view { height: 100%; min-width: 0; min-height: 0; box-sizing: border-box; overflow: auto; padding-block: 12px 40px; background: var(--smw-bg-workspace); }
.appearance-tabs { display: flex; gap: 12px; margin-top: 8px; border-bottom: 1px solid var(--smw-border); }
</style>
