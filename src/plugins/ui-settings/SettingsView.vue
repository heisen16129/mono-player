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
  plugins: [],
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
      <div class="settings-content" :class="{ 'native-settings': Object.hasOwn(settingsGroups, activeTab) }">
        <SlotOutlet v-if="activeTab" name="settings.tab" :entry-key="activeTab" />
        <p v-else role="status">{{ translations.scope('mono.settings-ui').t('no.tabs', locale === 'zh-CN' ? '暂无可用的设置页面。' : 'No settings tabs available.') }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
@import './settingsFolds.css';
@import './preferenceControls.css';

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
  background: var(--smw-bg-workspace);
}

.settings-content {
  min-width: 0;
  padding: 12px 0 20px;
}

</style>
