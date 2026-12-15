<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { SlotOutlet } from './plugins/ui-slots/renderer';
import PluginStartupOutlet from './plugin-host/startup/components/PluginStartupOutlet.vue';
import { useBuiltinUI } from './composables/useBuiltinUI';
import PluginUIRecovery from './plugin-host/ui/components/PluginUIRecovery.vue';
import PluginSurfaceBoundary from './plugin-host/ui/components/PluginSurfaceBoundary.vue';
import WindowControls from './plugins/window-controls-ui/recovery';
import { hostClient } from './platform/host';
import { useAppBootstrap } from './composables/useAppBootstrap';
import { useLyricsViewVisibility } from './plugins/lyrics-page-ui/composables/useLyricsViewVisibility';
import { usePlayerStore } from './stores/player';
import { bindFeatureSettings } from './plugin-host/ui/featureSettings';
import { getErrorMessage } from './utils/error';

const builtinUI = useBuiltinUI();
const player = usePlayerStore();
watch(builtinUI.applicationContext, service => {
  bindFeatureSettings(service?.get('mono.settings-loading'), error => { player.error = getErrorMessage(error); });
  player.setApplicationContext(service);
}, { immediate:true, flush:'sync' });
watch(builtinUI.playback,service=>player.setPlaybackService(service),{immediate:true,flush:'sync'});
watch(builtinUI.library,service=>player.setLibraryService(service),{immediate:true,flush:'sync'});
watch(builtinUI.playlistService,service=>player.setPlaylistService(service),{immediate:true,flush:'sync'});
watch(builtinUI.favoriteService,service=>player.setFavoriteService(service),{immediate:true,flush:'sync'});
const isAppReady = ref(false);
const { isLyricsDesktopTransparent, isLyricsOpen, isLyricsTransitioning } = useLyricsViewVisibility(builtinUI.lyricsPresentation);
const hasThemeBackground = computed(() => player.customThemes.some(theme=>theme.id===player.theme && Boolean(theme.background)));
const { startupThemeReady } = useAppBootstrap({ applicationContext: builtinUI.applicationContext, library: builtinUI.library, playback: builtinUI.playback,
  isAppReady, builtinUIReady: builtinUI.ready,
  loadLibraryPanelWidth:builtinUI.loadLibraryPanelWidth,player,
});
watch(startupThemeReady, ready => {
  if (ready) document.documentElement.removeAttribute('data-startup-pending');
}, { immediate: true, flush: 'sync' });

const isBuiltinUIReady = builtinUI.ready;
const hasBuiltinUIFailed = builtinUI.failed;
const startupPresentationFinished = ref(false);
const shellReady = computed(() => isAppReady.value && isBuiltinUIReady.value);
const showStartup = computed(() => !shellReady.value || !startupPresentationFinished.value);
const AppShellLayout = builtinUI.shell;
const AppShellIdentity = builtinUI.shellIdentity;
const AppMainContent = builtinUI.contentSurface;
const monoConnection = builtinUI.connectionStatus;
const connectionRecovering = computed(() => {
  const current = monoConnection.value;
  if (!current || hasBuiltinUIFailed.value) return false;
  return current.state === 'reconnecting'
    || current.state === 'connected' && current.generation !== undefined && current.generation > 1 && (builtinUI.sessionGeneration.value !== current.generation || !isAppReady.value);
});
const connectionRecoveryMessage = computed(() => monoConnection.value?.state === 'connected' ? '正在恢复 Mono 页面和业务状态…' : monoConnection.value?.message ?? '正在连接 Mono 服务…');
function retryMonoConnection() { hostClient.reconnect?.(); }
</script>

<template>
  <div v-if="connectionRecovering" class="mono-connection-shield">
    <div class="mono-connection-banner" role="status" aria-live="polite">
      <span>{{ connectionRecoveryMessage }}</span>
      <button v-if="monoConnection?.state === 'reconnecting'" type="button" @click="retryMonoConnection">立即重试</button>
    </div>
  </div>
  <WindowControls
    v-if="(showStartup && (!isBuiltinUIReady || !startupThemeReady)) || hasBuiltinUIFailed"
    class="floating-window-controls startup-window-controls"
    :startup-failed="hasBuiltinUIFailed"
  />
  <PluginUIRecovery v-if="hasBuiltinUIFailed" />
  <PluginStartupOutlet
    v-else-if="showStartup && startupThemeReady"
    :shell-ready="shellReady"
    :play-package="!startupPresentationFinished"
    @presentation-finished="startupPresentationFinished = true"
  />
  <PluginSurfaceBoundary :reset-key="AppShellIdentity">
    <template #fallback>
      <PluginUIRecovery />
      <WindowControls class="floating-window-controls startup-window-controls" :startup-failed="hasBuiltinUIFailed" />
    </template>
  <component
    :is="AppShellLayout"
    :key="AppShellIdentity[1]"
    v-if="isBuiltinUIReady && startupThemeReady"
    :ready="isAppReady"
    :startup-active="showStartup && !hasBuiltinUIFailed"
    :has-theme-background="hasThemeBackground"
    :lyrics-desktop-transparent="isLyricsDesktopTransparent"
    :lyrics-open="isLyricsOpen"
    :lyrics-transitioning="isLyricsTransitioning"
  >
    <template #overlays>

      <template v-if="isAppReady">
        <SlotOutlet name="settings.page" />
        <SlotOutlet name="shell.overlay" />
        <SlotOutlet name="lyrics.page" />
      </template>
    </template>

    <template v-if="isAppReady" #menu>
      <SlotOutlet name="shell.navigation" />
    </template>

    <template v-if="isAppReady" #content>
      <PluginSurfaceBoundary :reset-key="AppMainContent" :available="!!AppMainContent">
      <SlotOutlet name="shell.content" />
      </PluginSurfaceBoundary>
    </template>

    <template v-if="isAppReady" #dock>
      <SlotOutlet name="player.bar" />
    </template>
  </component>
  </PluginSurfaceBoundary>
</template>

<style scoped>
.mono-connection-banner {
  position: fixed;
  top: 10px;
  left: 50%;
  z-index: 10002;
  display: flex;
  align-items: center;
  gap: 12px;
  transform: translateX(-50%);
  padding: 8px 12px;
  color: var(--smw-text-primary, #1d1d1f);
  background: var(--smw-bg-panel, #fff);
  border: 1px solid var(--smw-border, #d8e2ed);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 12%);
  font: var(--smw-font-body, 400 14px/20px system-ui, sans-serif);
}
.mono-connection-shield {
  position: fixed;
  inset: 0;
  z-index: 10002;
  background: transparent;
}
.mono-connection-banner button {
  padding: 4px 8px;
  color: inherit;
  background: transparent;
  border: 1px solid var(--smw-border, #d8e2ed);
  border-radius: 6px;
  font: var(--smw-font-control, 600 13px/18px system-ui, sans-serif);
  cursor: pointer;
}
</style>
