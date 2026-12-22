<script setup lang="ts">
import { Plug, Settings, X } from '@lucide/vue';
import { inject, nextTick, onScopeDispose, provide, ref, type Component } from 'vue';
import { useNativeWindowPanels } from '../../ui-slots/renderer';
import { usePluginContext } from '../../remote-client/vue';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { getErrorMessage } from '../../../utils/error';
import { activeWindowShellKey } from './activeWindowShell';
import { hostDialogTarget } from '../../ui-layout/windowBackground';
import { preferredLocale } from '../../ui-language/locale';
import { useLayoutPanel } from '../../../plugin-host/ui/context';
import AppPageOutlet from '../AppPageOutlet.vue';
import PluginPageDialog from './PluginPageDialog.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ pluginId: string; expectedRevision: string; pluginOwnsManagerEntry?: boolean; nativeBody: Component }>();
const emit = defineEmits<{ failed: [cause: unknown] }>();
const ctx = usePluginContext();
const { notify } = useNotifications();
function failShell(error: unknown) {
  console.warn('[Mono] 插件整窗启动失败', error);
  notify('插件整窗启动失败，已回到原界面：' + getErrorMessage(error), 'error');
  emit('failed', error);
}
const frameElement = ref<HTMLElement>();
const frameAttempt = ref(0);
let disposed = false;
const shellReady = ref(true);
const dialogTarget = inject(hostDialogTarget, null);
onScopeDispose(() => { disposed = true; });
provide(activeWindowShellKey, {
  pluginId: props.pluginId,
  revision: props.expectedRevision,
  async close() { shellReady.value = false; },
  reopen() { if (!disposed) { frameAttempt.value++; shellReady.value = true; } },
});
const navigation = ctx['mono.navigation'];
const settingsOpen = ref(navigation.getSnapshot().isSettingsOpen);
const { hasSettings, hasPlugins, PluginsPanel, ContentSlots } = useNativeWindowPanels(ctx['mono.slots'], () => ({ activeView: settingsOpen.value ? 'settings' : 'home', locale: preferredLocale.value }));
const panel = useLayoutPanel();
onScopeDispose(navigation.subscribe(() => { settingsOpen.value = navigation.getSnapshot().isSettingsOpen; }));
const pluginsOpen = ref(false);
const closeButton = ref<HTMLButtonElement>();
const pluginButton = ref<HTMLButtonElement>();
async function openPlugins() {
  if (pluginsOpen.value) return;
  if (settingsOpen.value) navigation.update({ isSettingsOpen: false });
  pluginsOpen.value = true;
  await nextTick(); closeButton.value?.focus();
}
function closePlugins() {
  pluginsOpen.value = false;
  void nextTick(() => (pluginButton.value ?? frameElement.value)?.focus());
}
function closePluginPage() {
  ctx['mono.layout'].selectPanel(null);
  void nextTick(() => (pluginsOpen.value ? closeButton.value : frameElement.value)?.focus());
}
function handleEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.base-dialog-overlay')) {
    event.preventDefault(); closePlugins();
  }
}
function openSettings() {
  pluginsOpen.value = false;
  navigation.open('settings.page');
}
</script>

<template>
  <main class="external-interface">
    <div ref="frameElement" tabindex="-1" class="external-frame" :inert="pluginsOpen || settingsOpen || !!panel?.panelId">
      <component v-if="shellReady" :is="nativeBody" :key="frameAttempt" whole-window :open-manager="openPlugins" @failed="failShell" />
    </div>
    <nav class="mono-shell-tools" aria-label="Mono" :inert="pluginsOpen || settingsOpen || !!panel?.panelId">
      <button v-if="hasSettings" class="mono-shell-settings-fallback" type="button" aria-label="Mono 设置" title="Mono 设置" @click="openSettings"><Settings :size="17" /></button>
      <button v-if="hasPlugins && !props.pluginOwnsManagerEntry" ref="pluginButton" type="button" aria-label="Mono 插件" title="Mono 插件" @click="openPlugins"><Plug :size="17" /></button>
    </nav>
    <Teleport v-if="dialogTarget && pluginsOpen && hasPlugins" :to="dialogTarget">
    <div class="mono-shell-plugin-shade" :inert="!!panel?.panelId" @pointerdown.self="closePlugins">
      <section class="mono-shell-plugins" role="dialog" aria-modal="true" aria-label="Mono 插件" @keydown="handleEscape">
        <button ref="closeButton" class="mono-shell-close" type="button" aria-label="关闭插件管理" @click="closePlugins"><X :size="19" /></button>
        <PluginsPanel />
      </section>
    </div>
    </Teleport>
    <Teleport v-if="dialogTarget && panel?.panelId" :to="dialogTarget">
      <PluginPageDialog :key="panel.panelId" @close="closePluginPage">
        <ContentSlots><AppPageOutlet /></ContentSlots>
      </PluginPageDialog>
    </Teleport>
  </main>
</template>

<style scoped>
.external-interface { position: absolute; inset: 0; z-index: 1; overflow: hidden; }
.external-frame { width: 100%; height: 100%; }
.mono-shell-tools { position: absolute; z-index: 12; right: 64px; bottom: 32px; display: flex; align-items: center; gap: 6px; }
.mono-shell-tools button { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 50%; border: 1px solid #fff2; color: #fcf6fb; background: #241e25e8; cursor: pointer; }
.mono-shell-tools button:hover { background: #453644; }
/* Match the Lattice background without changing the gear or its geometry. */
.mono-shell-tools .mono-shell-settings-fallback {
  background: rgb(255 255 255 / 8%); backdrop-filter: blur(8px);
  box-shadow: 0 10px 30px rgb(0 0 0 / 24%);
}
.mono-shell-tools .mono-shell-settings-fallback:hover { background: rgb(255 255 255 / 16%); }
.mono-shell-tools button:focus-visible, .mono-shell-close:focus-visible { outline: 2px solid var(--smw-button-primary, #9dc8ff); outline-offset: 2px; }
.mono-shell-plugin-shade { position: fixed; inset: 0; z-index: 110; display: grid; place-items: center; background: #170e1b73; }
.mono-shell-plugins { position: relative; width: min(1060px, calc(100vw - 36px)); height: min(720px, calc(100vh - 36px)); overflow: hidden; border: 1px solid var(--smw-border); border-radius: var(--smw-overlay-radius, 16px); box-shadow: var(--smw-overlay-shadow); background: var(--smw-bg-workspace, #211c23); color: var(--smw-text-body); }
.mono-shell-plugins :deep(.plugin-host-manager) { padding-inline: 22px; --content-page-inline-padding: 22px; }
.mono-shell-plugins :deep(.install-button) { margin-right: 34px; }
.mono-shell-close { position: absolute; z-index: 2; top: 24px; right: 18px; width: 30px; height: 30px; display: grid; place-items: center; color: inherit; background: var(--smw-bg-panel, #28222e); border: 1px solid var(--smw-border-soft); border-radius: 7px; cursor: pointer; }
@media(max-width:650px) { .mono-shell-tools { right: 49px; bottom: 67px; gap: 4px; } .mono-shell-tools button { width: 34px; height: 34px; } }
</style>
