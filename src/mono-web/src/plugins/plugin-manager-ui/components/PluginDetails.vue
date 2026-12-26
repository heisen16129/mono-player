<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { readHostPluginReadme, type HostPackage } from '../../../plugin-host/package-management/packages';
import { usePluginContext } from '../../remote-client/vue';
import { pluginManagerFields } from '../../../components/plugins/configFields';
import PluginConfigPanel from '../../../components/plugins/PluginConfigPanel.vue';
import { settingsText } from '../../ui-language/settingsText';
import PluginDetailLayout from './PluginDetailLayout.vue';

type Tab = 'info' | 'settings' | 'permissions' | 'version';
const props = defineProps<{ item: HostPackage; initialTab: Tab; permissionLabels: Record<string, string>; toggleable: boolean; toggleDisabled: boolean; canOpenPage?: boolean; openPageDisabled?: boolean }>();
const emit = defineEmits<{ back: []; saved: []; toggle: []; openPage: [] }>();
const enabled = computed(() => props.item.desired === 'enabled');
const stateLabel = computed(() => settingsText(enabled.value ? 'ui.enabled' : 'ui.disabled'));
const actionLabel = computed(() => settingsText(enabled.value ? 'ui.disable' : 'ui.enable'));
const canConfigure = computed(() => Object.keys(pluginManagerFields(props.item.manifest.configSchema)).length > 0);
const selected = ref<Tab>(props.initialTab === 'settings' && !canConfigure.value ? 'info' : props.initialTab);
const tabs = computed(() => (['info', 'settings', 'permissions', 'version'] as const)
  .filter(tab => tab !== 'settings' || canConfigure.value));
const effectiveTab = computed(() => tabs.value.includes(selected.value) ? selected.value : 'info');
const ctx = usePluginContext();
const readme = ref<string | null>();
const loadingReadme = ref(false);
watch(effectiveTab, async (tab, _previous, onCleanup) => {
  if (tab !== 'info' || props.item.trust === 'builtin' || readme.value !== undefined) return;
  let cancelled = false;
  onCleanup(() => { cancelled = true; loadingReadme.value = false; });
  loadingReadme.value = true;
  try {
    const text = await readHostPluginReadme(ctx, props.item);
    if (!cancelled) readme.value = text?.trim() || null;
  } catch {
    if (!cancelled) readme.value = null;
  } finally {
    if (!cancelled) loadingReadme.value = false;
  }
}, { immediate: true });
const permissions = computed(() => [...new Set([...props.item.manifest.permissions, ...props.item.grants])]);
const requested = computed(() => new Set(props.item.manifest.permissions));
const granted = computed(() => new Set(props.item.grants));
const label = (tab: Tab) => settingsText(tab === 'settings' ? 'ui.settings' : 'ui.plugins.detail.' + tab);
const status = (value: boolean) => settingsText(value ? 'ui.plugins.detail.yes' : 'ui.plugins.detail.no');
const labeledTabs = computed(() => tabs.value.map(id => ({ id, label: label(id) })));
function chooseTab(id: string) {
  const tab = tabs.value.find(tab => tab === id);
  if (tab) selected.value = tab;
}
</script>

<template>
  <PluginDetailLayout :plugin="item.manifest" :tabs="labeledTabs" :active-tab="effectiveTab"
    :back-label="settingsText('ui.plugins.detail.back')" @back="emit('back')" @select="chooseTab">
    <template #action>
      <button v-if="canOpenPage" type="button" class="plugin-detail-status" :disabled="openPageDisabled"
        @click="emit('openPage')">{{ settingsText('ui.open.page') }}</button>
      <button v-if="toggleable" type="button" class="plugin-detail-status" :disabled="toggleDisabled"
        :aria-label="stateLabel + ': ' + actionLabel" :title="actionLabel" @click="emit('toggle')">{{ stateLabel }}</button>
      <span v-else class="plugin-detail-status">{{ stateLabel }}</span>
    </template>
    <section v-if="effectiveTab === 'info'" class="plugin-detail-panel" :aria-label="label('info')">
      <p v-if="loadingReadme" role="status">{{ settingsText('ui.plugins.detail.loading-readme') }}</p>
      <div v-else-if="readme" class="plugin-readme">{{ readme }}</div>
      <p v-else>{{ item.manifest.description?.trim() || settingsText('ui.plugins.detail.no-info') }}</p>
    </section>
    <section v-else-if="effectiveTab === 'settings'" class="plugin-detail-panel" :aria-label="label('settings')">
      <PluginConfigPanel plugin-manager :item="item" @close="selected = 'info'" @saved="emit('saved')" />
    </section>
    <section v-else-if="effectiveTab === 'permissions'" class="plugin-detail-panel" :aria-label="label('permissions')">
      <p v-if="!permissions.length">{{ settingsText('ui.this.plugin.declares.no.additional.permissions') }}</p>
      <table v-else>
        <thead><tr><th scope="col">{{ label('permissions') }}</th>
          <th scope="col">{{ settingsText('ui.plugins.detail.requested') }}</th>
          <th scope="col">{{ settingsText('ui.plugins.detail.granted') }}</th>
        </tr></thead>
        <tbody><tr v-for="permission in permissions" :key="permission">
          <th scope="row"><span v-if="permissionLabels[permission]">{{ permission.startsWith('subprocess.') ? settingsText('permission.' + permission) : permissionLabels[permission] }}</span><code>{{ permission }}</code></th>
          <td>{{ status(requested.has(permission)) }}</td><td>{{ status(granted.has(permission)) }}</td>
        </tr></tbody>
      </table>
    </section>
    <section v-else class="plugin-detail-panel" :aria-label="label('version')">
      <dl>
        <dt>{{ settingsText('ui.plugins.detail.installed-version') }}</dt><dd>{{ item.manifest.version }}</dd>
        <dt>{{ settingsText('ui.plugins.detail.id') }}</dt><dd><code>{{ item.manifest.id }}</code></dd>
        <dt>{{ settingsText('ui.plugins.detail.min-host') }}</dt><dd>{{ item.manifest.minHostVersion }}</dd>
      </dl>
    </section>
  </PluginDetailLayout>
</template>

<style scoped>
.plugin-detail-status { border: 1px solid var(--smw-border); border-radius: 20px; padding: 5px 10px; color: var(--smw-text-body); font: var(--smw-font-caption); white-space: nowrap; }
button.plugin-detail-status { background: transparent; cursor: pointer; }
button.plugin-detail-status:enabled:hover { background: var(--smw-bg-hover); }
button.plugin-detail-status:disabled { cursor: default; opacity: .6; }
.plugin-readme { padding: 16px; font: var(--smw-font-body); white-space: pre-wrap; overflow-wrap: anywhere; }
button:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
</style>
