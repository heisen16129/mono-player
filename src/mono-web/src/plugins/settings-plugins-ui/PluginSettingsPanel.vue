<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { settingsText } from '../ui-language/settingsText';
import { resolveLocale } from '../ui-language/i18n';
import { SlotOutlet } from '../ui-slots/renderer';
import { computed, ref } from 'vue';
import type { RuntimeEntry } from '../../plugin-host/runtime-management/entries';
import PluginConfigPanel from '../../components/plugins/PluginConfigPanel.vue';
import PluginEntryCard from './PluginEntryCard.vue';
import ProfileSwitcher from './ProfileSwitcher.vue';
import type { PanelSnapshot } from '../ui-settings/panelSnapshot';
import type { ProfileSelection } from '../../plugin-host/boot/profile';

const english = computed(() => resolveLocale(readSetting('locale')) === 'en-US');
const props = defineProps<{ entries: PanelSnapshot<RuntimeEntry[]>; profiles: PanelSnapshot<ProfileSelection> }>();
const entries = computed(() => props.entries.value.value ?? []);
const { loading, error } = props.entries;
const refresh = props.entries.invalidate;
const builtins = computed(() => entries.value.filter(entry => entry.package.trust === 'builtin'));
const builtinGroups = computed(() => {
  const groups = new Map<string, RuntimeEntry[]>();
  for (const entry of builtins.value) {
    const path = entry.entryId.slice(0, entry.entryId.lastIndexOf(':'));
    const items = groups.get(path) ?? [];
    items.push(entry); groups.set(path, items);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([path, items]) => ({ path, items }));
});
const selected = ref('');
const configurable = computed(() => builtins.value.map(entry => entry.package).filter(item => Object.keys(item.manifest.configSchema?.fields ?? {}).length > 0));
const configuring = computed(() => configurable.value.find(item => item.manifest.id === selected.value));
</script>

<template>
  <section class="settings-section">
    <h2>{{ settingsText('plugins') }}</h2>
    <ProfileSwitcher :english="english" :snapshot="profiles" />
    <details class="plugin-settings-group" open>
      <summary>{{ settingsText('built.in.plugins') }}</summary>
      <div class="plugin-settings-body">
      <small v-if="loading && !props.entries.value.value" role="status">{{ settingsText('loading.plugins') }}</small>
      <div v-else-if="error && !props.entries.value.value" role="alert">
        <p>{{ settingsText('unable.to.load.plugin.settings') }}</p>
        <button type="button" @click="refresh">{{ settingsText('retry') }}</button>
      </div>
      <template v-else>
        <small v-if="!builtins.length">{{ settingsText('no.built.in.plugins.available') }}</small>
        <template v-for="group in builtinGroups" :key="group.path">
        <p v-if="builtinGroups.length > 1" class="include-path">{{ group.path }}</p>
        <div class="builtin-grid">
          <PluginEntryCard v-for="entry in group.items" :key="entry.entryId" :entry="entry" :english="english"
            @configure="selected = entry.package.manifest.id" />
        </div>
        </template>
        <PluginConfigPanel v-if="configuring" :key="configuring.manifest.id + configuring.revision" :item="configuring" @close="selected = ''" />
      </template>
      </div>
    </details>
    <SlotOutlet name="settings.plugins.extensions" />
  </section>
</template>

<style scoped>
.settings-section, .plugin-settings-body { display: grid; gap: 12px; }
.plugin-settings-group { min-width: 0; border: 1px solid var(--smw-border); border-radius: 8px; }
.builtin-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 8px; }
@container (max-width: 320px) { .builtin-grid { grid-template-columns: minmax(0, 1fr); } }
.include-path { overflow-wrap: anywhere; font: var(--smw-font-caption); color: var(--smw-text-secondary); }
p { margin: 0; font: var(--smw-font-section-title);  color: var(--smw-text-body); }
small { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
button { padding: 8px 12px; border: 1px solid var(--smw-border); border-radius: 8px; background: var(--smw-bg-input); color: var(--smw-text-body); font: var(--smw-font-control); text-align: left; }
.plugin-settings-body :deep(.plugin-config-panel input:not([type=checkbox])), .plugin-settings-body :deep(.plugin-config-panel select) { min-width: 0; max-width: 60%; }
.plugin-settings-body :deep(.plugin-config-panel footer) { flex-wrap: wrap; }
</style>
