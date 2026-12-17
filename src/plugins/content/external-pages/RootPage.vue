<script setup lang="ts">
import { Plug, Settings, X } from '@lucide/vue';
import { computed, inject, nextTick, onMounted, onScopeDispose, provide, ref } from 'vue';
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
import { useNativeWindowPanels } from '../../ui-slots/renderer';
import { usePluginContext } from '../../remote-client/vue';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { getErrorMessage } from '../../../utils/error';
import { activeWindowShellKey } from './activeWindowShell';
import { bindWindowPlayback, createWindowLyricsLifecycle } from './windowPlayback';
import { usePluginService } from '../../remote-client/useService';
import { useLyricsViewVisibility } from '../../lyrics-page-ui/composables/useLyricsViewVisibility';
import type {} from '../../lyrics-page-ui';
import { hostDialogTarget } from '../../ui-layout/windowBackground';
import { readHomeBackdropEffects } from '../../ui-layout/homeBackdrop';
import { bindWindowSettings } from './windowSettings';
import { createPluginManagerPageService } from '../../plugin-manager-ui/services/pageService';
import { bindWindowPlaylist, createWindowPlaylistService } from './windowPlaylist';
import type {} from '../../playlist/service';
import type {} from '../../playlist/add-dialog';
import type {} from '../../playlist/edit-dialog';
import type {} from '../../playlist/cover-crop';
import type {} from '../../library';
import { bindWindowSlotAnchor, projectWindowAnchor, type WindowAnchor } from './windowSlotAnchor';
import { preferredLocale } from '../../ui-language/locale';
import type { TrackPageBinder } from '../../../plugin-host/pages/trackPage';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ pluginId: string; expectedRevision: string; pluginOwnsManagerEntry?: boolean; handoff?: Promise<void> }>();
const emit = defineEmits<{ failed: [cause: unknown] }>();
const ctx = usePluginContext();
const { notify } = useNotifications();
function failShell(error: unknown) {
  console.warn('[Mono] 插件整窗启动失败', error);
  notify('插件整窗启动失败，已回到原界面：' + getErrorMessage(error), 'error');
  emit('failed', error);
}
const frame = ref<InstanceType<typeof PluginPackagePage>>();
const shellElement = ref<HTMLElement>();
const frameElement = ref<HTMLElement>();
const settingsAnchor = ref<WindowAnchor | null>(null);
const frameAttempt = ref(0);
let disposed = false;
const shellReady = ref(!props.handoff);
const lyricsLifecycle = createWindowLyricsLifecycle();
const lyricsPresentation = usePluginService('mono.lyrics-page-ui.presentation');
const { isLyricsOpen } = useLyricsViewVisibility(lyricsPresentation);
const dialogTarget = inject(hostDialogTarget, null);
const layers = usePluginService('mono.lyrics-page-ui.layers'), backdropOwner = Symbol();
let releaseHomeTransitions: (() => void) | undefined;
function clearOpenTransition() {
  releaseHomeTransitions?.();
  releaseHomeTransitions = undefined;
}
const clearBackdrop = () => layers.value?.closeBackground(backdropOwner);
onScopeDispose(() => { disposed = true; clearOpenTransition(); clearBackdrop(); lyricsLifecycle.close(); });
onMounted(async () => {
  try {
    await props.handoff;
    if (!disposed) shellReady.value = true;
  } catch (error) {
    if (!disposed) failShell(error);
  }
});
provide(activeWindowShellKey, {
  pluginId: props.pluginId,
  revision: props.expectedRevision,
  async close() { clearOpenTransition(); clearBackdrop(); await frame.value?.close(); lyricsLifecycle.close(); },
  reopen() { if (!disposed) frameAttempt.value++; },
});
const navigation = ctx['mono.navigation'];
const settingsOpen = ref(navigation.getSnapshot().isSettingsOpen);
const { hasSettings, hasSettingsAction, SettingsAction, hasPlugins, hasLyrics, PluginsPanel, hasPlaylistDialogs } = useNativeWindowPanels(ctx['mono.slots'], () => ({ activeView: settingsOpen.value ? 'settings' : 'home', locale: preferredLocale.value }));
const bindPlayback = bindWindowPlayback(() => hasLyrics.value && Boolean(lyricsPresentation.value) && !disposed, options => {
  if (!options.showLyrics) {
    if (!layers.value) throw {code:'UNSUPPORTED'};
    layers.value.open({...options,owner:backdropOwner});
    return;
  }
  lyricsLifecycle.open(lyricsPresentation.value, () => {
    if (layers.value) layers.value.open({moveBackground:options.moveBackground});
    else navigation.open('lyrics.page');
  });
},clearBackdrop, transitions => {
  const presentation = lyricsPresentation.value;
  if (!presentation) throw { code:'UNSUPPORTED' };
  clearOpenTransition();
  releaseHomeTransitions = presentation.useHomeTransitions(transitions);
});
const bindAnchor = bindWindowSlotAnchor(() => hasSettings.value && hasSettingsAction.value && !disposed, anchor => {
  const iframe = frameElement.value?.querySelector('iframe');
  const shell = shellElement.value;
  settingsAnchor.value = anchor && iframe && shell
    ? projectWindowAnchor(anchor, iframe.getBoundingClientRect(), shell.getBoundingClientRect()) : null;
  return settingsAnchor.value !== null;
});
const customSettingsEntry = ref(false);
const bindSettings = bindWindowSettings(() => hasSettings.value && !disposed, openSettings, visible => { customSettingsEntry.value = visible; });
const playlistOpen = ref(false);
let unsubscribePlaylist: (() => void) | undefined;
function watchPlaylistDialogs() {
  const add = ctx.get('mono.playlist.add.dialog.state');
  const edit = ctx.get('mono.playlist.edit.dialog.state');
  if (!add || !edit || pluginsOpen.value || settingsOpen.value) throw { code: 'CONFLICT' };
  if (playlistOpen.value) return false;
  if (!unsubscribePlaylist) {
    const update = () => { playlistOpen.value = Boolean(add.getSnapshot().addToPlaylistTrack || edit.getSnapshot().isPlaylistDialogOpen); };
    const stopAdd = add.subscribe(update), stopEdit = edit.subscribe(update);
    unsubscribePlaylist = () => { stopAdd(); stopEdit(); };
  }
  return true;
}
const findTrack = (id: number) => ctx.get('mono.library')?.state.getSnapshot().tracks.find(track => track.id === id);
const playlistActions = {
  available: () => !disposed && hasPlaylistDialogs.value && Boolean(ctx.get('mono.playlist')),
  findTrack,
  async refresh() { await ctx.get('mono.playlist')?.playlists(); },
  open(track: NonNullable<ReturnType<typeof findTrack>>) {
    if (watchPlaylistDialogs()) ctx.get('mono.playlist')?.openAdd(track);
  },
  openCreate() {
    if (watchPlaylistDialogs()) ctx.get('mono.playlist.edit.dialog.state')?.openCreate();
  },
};
const bindPlaylist = bindWindowPlaylist(playlistActions);
const playlistPageService = createWindowPlaylistService(playlistActions);
function clearPlaylist() {
  unsubscribePlaylist?.();
  unsubscribePlaylist = undefined;
  if (playlistOpen.value) {
    ctx.get('mono.playlist.cover-crop.dialog.state')?.closeCrop();
    ctx.get('mono.playlist.edit.dialog.state')?.closeCreate();
    ctx.get('mono.playlist.add.dialog.state')?.closeAdd();
  }
  playlistOpen.value = false;
}
onScopeDispose(clearPlaylist);
const bindPage: TrackPageBinder = (dispatch, isCurrent) => {
  dispatch = bindPlayback(dispatch, isCurrent);
  dispatch = bindAnchor(dispatch, isCurrent);
  dispatch = bindSettings(dispatch, isCurrent);
  const next = bindPlaylist(dispatch, isCurrent);
  return async request => {
    if (request.method !== 'page.homeBackdrop.apply') return next(request);
    if (disposed || !isCurrent()) throw { code:'PLUGIN_DISABLED' };
    const effects=readHomeBackdropEffects(request.params);
    if (!layers.value) return false;
    if (effects.blur || effects.lyrics) layers.value.open({
      showLyrics:false, owner:backdropOwner, blur:effects.blur, wallLyrics:effects.lyrics,
    });
    else clearBackdrop();
    return true;
  };
};
function clearPageEntries() {
  clearOpenTransition();
  clearBackdrop();
  clearPlaylist();
  settingsAnchor.value = null;
  customSettingsEntry.value = false;
}
const anchoredSettings = computed(() => hasSettings.value && hasSettingsAction.value ? settingsAnchor.value : null);
onScopeDispose(navigation.subscribe(() => { settingsOpen.value = navigation.getSnapshot().isSettingsOpen; }));
const pluginsOpen = ref(false);
const closeButton = ref<HTMLButtonElement>();
const pluginButton = ref<HTMLButtonElement>();
const managerPageService = createPluginManagerPageService({
  available: () => !disposed && Boolean(dialogTarget) && hasPlugins.value && !isLyricsOpen.value && !playlistOpen.value,
  open: openPlugins,
});
const pageServices = [playlistPageService,managerPageService] as const;
async function openPlugins() {
  if (pluginsOpen.value) return;
  if (settingsOpen.value) navigation.update({ isSettingsOpen: false });
  pluginsOpen.value = true;
  await nextTick(); closeButton.value?.focus();
}
function closePlugins() {
  pluginsOpen.value = false;
  void nextTick(() => (pluginButton.value ?? frameElement.value?.querySelector('iframe'))?.focus());
}
function handleEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.base-dialog-overlay')) {
    event.preventDefault(); closePlugins();
  }
}
function openSettings() {
  pluginsOpen.value = false;
  navigation.openSettingsView();
}
</script>

<template>
  <main ref="shellElement" class="external-interface">
    <div ref="frameElement" class="external-frame" :inert="pluginsOpen || settingsOpen || playlistOpen || isLyricsOpen">
      <PluginPackagePage v-if="shellReady" ref="frame" :key="frameAttempt" :plugin-id="props.pluginId" :expected-revision="props.expectedRevision"
        :bind-page="bindPage" :page-service="pageServices" native-anchor-updates @unready="clearPageEntries" :load-timeout-ms="12000" recover-immediately @failed="failShell" />
      <p v-else class="shell-loading" role="status">正在切换界面…</p>
    </div>
    <div v-if="anchoredSettings" class="mono-anchored-settings" :inert="pluginsOpen || settingsOpen"
      :style="{ left: anchoredSettings.x + 'px', top: anchoredSettings.y + 'px', width: anchoredSettings.width + 'px', height: anchoredSettings.height + 'px' }">
      <SettingsAction />
    </div>
    <nav class="mono-shell-tools" aria-label="Mono" :inert="pluginsOpen || settingsOpen">
      <button v-if="hasSettings && !anchoredSettings && !customSettingsEntry" class="mono-shell-settings-fallback" type="button" aria-label="Mono 设置" title="Mono 设置" @click="openSettings"><Settings :size="17" /></button>
      <button v-if="hasPlugins && !props.pluginOwnsManagerEntry" ref="pluginButton" type="button" aria-label="Mono 插件" title="Mono 插件" @click="openPlugins"><Plug :size="17" /></button>
    </nav>
    <Teleport v-if="dialogTarget && pluginsOpen && hasPlugins" :to="dialogTarget">
    <div class="mono-shell-plugin-shade" @pointerdown.self="closePlugins">
      <section class="mono-shell-plugins" role="dialog" aria-modal="true" aria-label="Mono 插件" @keydown="handleEscape">
        <button ref="closeButton" class="mono-shell-close" type="button" aria-label="关闭插件管理" @click="closePlugins"><X :size="19" /></button>
        <PluginsPanel />
      </section>
    </div>
    </Teleport>
  </main>
</template>

<style scoped>
.external-interface { position: absolute; inset: 0; z-index: 1; overflow: hidden; }
.external-frame { width: 100%; height: 100%; }
.shell-loading { padding: 24px; }
.mono-anchored-settings { position:absolute; z-index:12; display:grid; place-items:center; }
.mono-anchored-settings :deep(button) { display:grid; place-items:center; width:100%; height:100%; padding:0; color:#fcf6fb; background:transparent; cursor:pointer; border:1px solid transparent; border-radius:12px; }
.mono-anchored-settings :deep(button:hover) { background:color-mix(in srgb,currentColor 10%,transparent); }
.mono-anchored-settings :deep(button:focus-visible) { outline:2px solid var(--smw-button-primary,#9dc8ff); outline-offset:2px; }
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
