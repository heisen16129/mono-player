<script setup lang="ts">
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { settingsText } from '../ui-language/settingsText';
import { resolveLocale } from '../ui-language/i18n';
import { SlotOutlet } from '../ui-slots/renderer';
import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { listRuntimeEntries, type RuntimeEntry } from '../../plugin-host/runtime-management/entries';
import PluginConfigPanel from '../../components/plugins/PluginConfigPanel.vue';
import { usePlayerStore } from '../../stores/player';
import PluginEntryCard from './PluginEntryCard.vue';
import ProfileSwitcher from './ProfileSwitcher.vue';

const player = usePlayerStore();
const english = computed(() => resolveLocale(player.settings.locale) === 'en-US');
const entries = shallowRef<RuntimeEntry[]>([]);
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
const loading = ref(true);
const error = ref(false);
const configurable = computed(() => builtins.value.map(entry => entry.package).filter(item => Object.keys(item.manifest.configSchema?.fields ?? {}).length > 0));
const configuring = computed(() => configurable.value.find(item => item.manifest.id === selected.value));
let active = true, revision = 0;
async function refresh() {
  const current = ++revision;
  loading.value = true; error.value = false;
  try {
    const items = await listRuntimeEntries(ctx);
    if (active && current === revision) entries.value = items;
  } catch { if (active && current === revision) error.value = true; }
  finally { if (active && current === revision) loading.value = false; }
}
const stop = ctx.on('mono/plugins/runtime-changed', () => { void refresh(); });
onMounted(refresh);
onScopeDispose(() => { active = false; revision++; stop(); });
</script>

<template>
  <section class="settings-section">
    <h2>{{ settingsText('plugins') }}</h2>
    <ProfileSwitcher :english="english" />
    <details class="plugin-settings-group" open>
      <summary>{{ settingsText('built.in.plugins') }}</summary>
      <div class="plugin-settings-body">
      <small v-if="loading" role="status">{{ settingsText('loading.plugins') }}</small>
      <div v-else-if="error" role="alert">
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
.builtin-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 10px; }
.include-path { overflow-wrap: anywhere; font: var(--smw-font-caption); color: var(--smw-text-secondary); }
p { margin: 0; font: var(--smw-font-section-title);  color: var(--smw-text-body); }
small { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
button { padding: 8px 12px; border: 1px solid var(--smw-border); border-radius: 8px; background: var(--smw-bg-input); color: var(--smw-text-body); font: var(--smw-font-control); text-align: left; }
.plugin-settings-body :deep(.plugin-config-panel input:not([type=checkbox])), .plugin-settings-body :deep(.plugin-config-panel select) { min-width: 0; max-width: 60%; }
.plugin-settings-body :deep(.plugin-config-panel footer) { flex-wrap: wrap; }
</style>
