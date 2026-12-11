<script setup lang="ts">
import { loadSettingsGroups, readSetting } from '../../plugin-host/ui/featureSettings';
import { translations } from '../ui-language/translations';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import SettingsHeader from './components/SettingsHeader.vue';
import SettingsTabs from './components/SettingsTabs.vue';
import { SlotOutlet } from '../ui-slots/renderer';
import type { SettingsTabsService } from './model';

const props = defineProps<{ tabs: SettingsTabsService }>();
const player = usePlayerStore();
defineEmits<{ close: [] }>();
const activeTab = ref('');
const settingsGroups: Record<string, readonly string[]> = {
  general: ['mono.ui-layout', 'mono.library', 'mono.search-history', 'mono.scan.dialog', 'mono.shortcuts'],
  interface: ['mono.track-cover', 'mono.track-metadata.dialog', 'mono.change-cover.dialog', 'mono.track-info'],
  playback: ['mono.playback', 'mono.sleep-timer'],
  system: ['mono.playback'],
  lyrics: ['mono.lyrics-page-ui', 'mono.background-media', 'mono.playback-bar', 'mono.local-lyrics-service', 'mono.online-search', 'mono.lyrics-search'],
};
watch(activeTab, tab => {
  const groups = settingsGroups[tab];
  if (groups) void loadSettingsGroups(groups).catch(error => {
    if (activeTab.value === tab) player.error = error instanceof Error ? error.message : String(error);
  });
}, { immediate: true });
watch([activeTab, () => props.tabs], ([tab, tabs], _previous, cleanup) => {
  if (tab) cleanup(tabs.openPanel(tab));
}, { immediate: true, flush: 'sync' });
const entries = shallowRef(props.tabs.getSnapshot());
const stop = watch(() => props.tabs, (tabs, _previous, cleanup) => {
  const update = () => {
    entries.value = tabs.getSnapshot();
    if (!entries.value.some(tab => tab.id === activeTab.value)) activeTab.value = entries.value[0]?.id ?? '';
  };
  update(); cleanup(tabs.subscribe(update));
}, { immediate: true, flush: 'sync' });
onScopeDispose(stop);
const locale = computed(() => readSetting('locale'));
const settingsTabItems = computed(() => entries.value.map(tab => ({ id: tab.id, label: translations.scope('mono.settings-ui').t('tab.' + tab.id, locale.value === 'zh-CN' ? tab.label : tab.englishLabel) })));
function selectSettingsTab(tab: string | null) {
  if (tab && entries.value.some(item => item.id === tab)) activeTab.value = tab;
}
</script>

<template>
  <section class="settings-view settings-folds settings-typography">
    <SettingsHeader :title="t(locale, 'preferences')" :locale="locale" @close="$emit('close')" />
    <div class="settings-body">
      <SettingsTabs class="settings-tab-bar" :label="t(locale, 'settings')" :items="settingsTabItems" :model-value="activeTab" @select="selectSettingsTab" />
      <div class="settings-content">
        <SlotOutlet v-if="activeTab" name="settings.tab" :entry-key="activeTab" />
        <p v-else role="status">{{ translations.scope('mono.settings-ui').t('no.tabs', locale === 'zh-CN' ? '暂无可用的设置页面。' : 'No settings tabs available.') }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
@import './settingsFolds.css';

.settings-view {
  --button-min-height: 32px;
  --button-padding-x: 12px;

  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 20px 18px 0;
  background: var(--smw-bg-workspace);
}

.settings-body {
  display: block;
  flex: 1 1 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  scrollbar-gutter: auto;
}

.settings-body::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

.settings-tab-bar {
  position: sticky;
  top: 0;
  z-index: 1;
  background: transparent;
}

.settings-content {
  min-width: 0;
  padding: 16px 0 20px;
}

.settings-section {
  display: grid;
  gap: 12px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--smw-border);
}

.settings-section h2 {
  margin: 0;
  font: var(--smw-font-section-title);
}

.settings-content :deep(.settings-section) {
  gap: 12px;
  border-bottom: 0;
  padding-bottom: 0;
}

.settings-content > :deep(.settings-section > h2) {
  display: none;
  margin: 0 0 2px;
  font: var(--smw-font-section-title);
  color: var(--smw-text-secondary);
}

.settings-content :deep(.settings-section > .setting-group) {
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-panel);
}

.settings-content :deep(.setting-group > p) {
  font: var(--smw-font-section-title);
}

.settings-content :deep(.option-list),
.settings-content :deep(.inline-options) {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.settings-content :deep(.option-row) {
  position: relative;
  display: inline-flex;
  flex: 1 1 0;
  justify-content: center;
  gap: 10px;
  min-width: 0;
  min-height: 36px;
  box-sizing: border-box;
  padding: 8px 12px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  background: var(--smw-bg-input);
  color: var(--smw-text-body);
  font: var(--smw-font-control);
  text-align: center;
  cursor: pointer;
  transition: background 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
}

.settings-content :deep(.option-row input:is([type='radio'], [type='checkbox'])) {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.settings-content :deep(.option-row:hover) {
  background: var(--smw-bg-hover);
  color: var(--smw-text-primary);
}

.settings-content :deep(.option-row:has(input:checked)),
.settings-content :deep(.toggle-button[aria-pressed='true']),
.settings-content :deep(.source-action.active) {
  z-index: 1;
  border-color: var(--smw-border-strong);
  background: var(--smw-bg-selected);
  color: var(--smw-text-primary);
  font-weight: var(--smw-font-weight-medium);
  box-shadow: none;
}

.settings-view .settings-content :deep(button[aria-pressed='true']) {
  font-weight: var(--smw-font-weight-medium);
}

.settings-content :deep(.option-row:has(input:focus-visible)) {
  z-index: 2;
  outline: 2px solid var(--smw-button-primary);
  outline-offset: 2px;
}

.settings-content :deep(.option-row:has(input[type='checkbox'])) {
  justify-content: center;
  text-align: center;
}

.settings-content :deep(.option-list:has(input[type='checkbox'])),
.settings-content :deep(.inline-options:has(input[type='checkbox'])) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.settings-content :deep(.option-row:has(input[type='checkbox']):last-child:nth-child(odd)) {
  grid-column: 1 / -1;
}

.settings-content :deep(.option-list:has(input[type='radio'])),
.settings-content :deep(.inline-options:has(input[type='radio'])) {
  gap: 0;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  background: var(--smw-bg-input);
}

.settings-content :deep(.option-list .option-row:has(input[type='radio'])),
.settings-content :deep(.inline-options .option-row:has(input[type='radio'])) {
  border-radius: 0;
  border-color: transparent;
}

.settings-content :deep(.option-row:has(input[type='radio']):first-child) {
  border-radius: 7px 0 0 7px;
}

.settings-content :deep(.option-row:has(input[type='radio']):last-child) {
  border-radius: 0 7px 7px 0;
}

.settings-content :deep(.option-row:has(input[type='radio']:checked)) {
  border-color: var(--smw-border-strong);
}

.settings-content :deep(.shortcut-row) {
  grid-template-columns: minmax(100px, 1fr) minmax(0, 1.2fr);
  gap: 12px;
}

@media (max-width: 400px) {
  .settings-content :deep(.shortcut-row) {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
