<script setup lang="ts">
import { computed, provide, ref, shallowRef, watch } from 'vue';
import { SlotOutlet } from './plugins/ui-slots/renderer';
import PluginStartupOutlet from './plugin-host/startup/components/PluginStartupOutlet.vue';
import type {} from './plugin-host/startup/views';
import { lyricsPageStartupReady } from './plugin-host/startup/state';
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
import { useLayoutPanel } from './plugin-host/ui/context';
import { createBackgroundMedia } from './platform/backgroundMedia';
import { useThemeResource } from './composables/useBackgroundResource';
import ThemeBackground from './plugins/ui-layout/components/ThemeBackground.vue';
import { hostDialogTarget, themeBackgroundPresentation, windowBackgroundSource } from './plugins/ui-layout/windowBackground';
import { followsHomeLyricsBackground, lyricsAppearanceResolved } from './plugins/lyrics-renderers/composables/useLyricsAppearance';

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
const { isLyricsDesktopTransparent, isLyricsOpen, isLyricsTransitioning, moveBackground, homeFadeDuration } = useLyricsViewVisibility(builtinUI.lyricsPresentation);
const layoutState = useLayoutPanel(builtinUI.layout);
const theme = computed(() => player.customThemes.find(theme => theme.id === player.theme));
const packageArtwork = computed(() => theme.value?.variables['--smw-shell-package-artwork'] === '1');
const startupLightBackdrop = computed(() => theme.value?.variables['--smw-shell-backdrop'] === 'startupLight');
const sharedWindowBackground = computed(() => startupLightBackdrop.value || theme.value?.variables['--smw-shell-shared-background'] === '1');
const media = computed(() => {
  const ctx = builtinUI.applicationContext.value;
  return ctx ? createBackgroundMedia(ctx) : undefined;
});
const themeBackground = useThemeResource(() => theme.value?.id || '', 'background', () => theme.value?.background || '', () => true, () => media.value);
const themeStill = useThemeResource(() => theme.value?.id || '', 'preview', () => theme.value?.preview || '', () => packageArtwork.value, () => media.value);
const themeVideo = computed(() => packageArtwork.value ? theme.value?.variables['--smw-shell-package-video'] || '' : '');
const hasThemeBackground = computed(() => Boolean(theme.value?.background) && !packageArtwork.value);
const source = computed(() => windowBackgroundSource(isLyricsOpen.value, lyricsAppearanceResolved.value));
const showThemeBackground = computed(() => source.value === 'theme'
  || (isLyricsOpen.value && isLyricsTransitioning.value) || (!moveBackground.value && followsHomeLyricsBackground.value));
const dialogTarget = shallowRef<HTMLElement | null>(null);
provide(hostDialogTarget, dialogTarget);
provide(themeBackgroundPresentation, computed(() => ({
  image: themeVideo.value ? themeStill.value : themeBackground.value,
  artwork: packageArtwork.value, photo: hasThemeBackground.value,
  startupLight: startupLightBackdrop.value, video: themeVideo.value,
})));
const hostClasses = computed(() => ({
  'sidebar-collapsed': layoutState.value?.sidebarCollapsed,
  'lyrics-open': isLyricsOpen.value || isLyricsTransitioning.value,
  'lyrics-stationary-background': !moveBackground.value,
  'lyrics-use-home-background': !moveBackground.value && (isLyricsOpen.value || isLyricsTransitioning.value) && followsHomeLyricsBackground.value,
  'lyrics-transitioning': isLyricsTransitioning.value,
  'lyrics-desktop-transparent': isLyricsDesktopTransparent.value,
  'has-theme-background': hasThemeBackground.value,
  'package-theme-background': packageArtwork.value,
  'startup-light-backdrop': startupLightBackdrop.value,
  'shared-window-background': sharedWindowBackground.value,
}));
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
const startupPageStopped = ref(false);
const startupViews = computed(() => builtinUI.applicationContext.value?.get('mono.startup.views'));
const shellReady = computed(() => isAppReady.value && isBuiltinUIReady.value && builtinUI.homepageReady.value);
const showStartup = computed(() => !shellReady.value || !startupPresentationFinished.value);
provide(lyricsPageStartupReady, computed(() => !showStartup.value && startupPageStopped.value));
async function finishStartupPresentation(cleanup: Promise<void>) {
  startupPresentationFinished.value = true;
  try {
    await cleanup;
    startupPageStopped.value = true;
  } catch (error) {
    console.warn('Startup page cleanup failed', error);
  }
}
const AppSlotHost = builtinUI.shell;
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
    :views="startupViews"
    :can-load-client="Boolean(hostClient.admitClient && hostClient.readClientResource)"
    :play-package="!startupPresentationFinished"
    @presentation-finished="finishStartupPresentation"
  />
  <PluginSurfaceBoundary :reset-key="AppShellIdentity">
    <template #fallback>
      <PluginUIRecovery />
      <WindowControls class="floating-window-controls startup-window-controls" :startup-failed="hasBuiltinUIFailed" />
    </template>
    <component :is="AppSlotHost" v-if="isBuiltinUIReady && startupThemeReady"
      :key="AppShellIdentity[1]" v-slot="{ ContentLayout, DefaultLayout, HostLayerOutlet }">
      <main class="mono-window" :class="hostClasses" :style="homeFadeDuration === undefined ? undefined : { '--lyrics-home-fade-time': homeFadeDuration + 'ms' }">
        <div class="window-background" data-mono-layer="background">
          <ThemeBackground v-if="showThemeBackground && !isLyricsDesktopTransparent"
            :live="isAppReady && !showStartup" />
        </div>
        <div class="app-shell-content-layer" data-mono-layer="content">
          <component :is="ContentLayout" v-if="shellReady">
            <component :is="DefaultLayout" :lyrics-covered="isLyricsOpen || isLyricsTransitioning">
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
            <SlotOutlet v-if="isAppReady" name="shell.overlay" />
          </component>
        </div>
        <div class="app-shell-lyrics-layer" data-mono-layer="lyrics">
          <component :is="HostLayerOutlet" v-if="isAppReady" name="lyrics.page" />
        </div>
        <div class="app-shell-dialog-layer" data-mono-layer="dialogs">
          <div ref="dialogTarget" class="app-shell-dialog-target"></div>
          <template v-if="isAppReady">
            <component :is="HostLayerOutlet" name="settings.page" />
            <component :is="HostLayerOutlet" name="shell.runtime" />
            <component :is="HostLayerOutlet" name="shell.dialogs" />
            <component :is="HostLayerOutlet" name="shell.settings-overlays" />
          </template>
        </div>
        <div class="app-shell-notification-layer" data-mono-layer="notifications">
          <component :is="HostLayerOutlet" v-if="isAppReady" name="shell.notifications" />
        </div>
        <Teleport v-if="showStartup && !hasBuiltinUIFailed" to="body">
          <component :is="HostLayerOutlet" name="shell.window-controls" :slot-props="{ class: 'floating-window-controls startup-window-controls' }">
            <WindowControls class="floating-window-controls startup-window-controls" />
          </component>
        </Teleport>
        <Teleport v-else-if="isAppReady" to="body">
          <component :is="HostLayerOutlet" name="shell.window-controls"
            :slot-props="{ class: ['floating-window-controls', { 'lyrics-open': isLyricsOpen || isLyricsTransitioning }] }" />
        </Teleport>
      </main>
    </component>
  </PluginSurfaceBoundary>
</template>

<style>
.mono-wallpaper-mode .floating-window-controls { display: none; }
</style>

<style scoped>
@property --app-sidebar-width {
  syntax: '<length>';
  inherits: false;
  initial-value: 260px;
}

.mono-window {
  --app-sidebar-width: var(--sidebar-width);
  --sidebar-motion-duration: 340ms;
  --sidebar-motion-easing: cubic-bezier(0.22, 0.76, 0.22, 1);
  grid-template-columns: var(--app-sidebar-width) minmax(0, 1fr);
  transition: --app-sidebar-width var(--sidebar-motion-duration) var(--sidebar-motion-easing);
}

.mono-window.sidebar-collapsed {
  --app-sidebar-width: var(--sidebar-collapsed-width);
}

.mono-window.lyrics-desktop-transparent {
  --lyrics-window-base: transparent;
  background: transparent !important;
}

.window-background {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.app-shell-content-layer, .app-shell-lyrics-layer, .app-shell-dialog-layer, .app-shell-dialog-target, .app-shell-notification-layer { display: contents; }
/* An error message from a public overlay cannot occupy a normal content grid cell. */
.app-shell-lyrics-layer > :deep(.mono-slot-fallback),
.app-shell-dialog-layer > :deep(.mono-slot-fallback),
.app-shell-notification-layer > :deep(.mono-slot-fallback) {
  position: absolute; inset: auto 12px calc(var(--player-height) + 12px) 12px; z-index: 100;
}

.mono-window.lyrics-desktop-transparent :deep(.external-interface),
.mono-window.lyrics-open:has(.web-wallpaper-editing) :deep(.external-interface),
.mono-window.lyrics-desktop-transparent :deep(.app-shell-menu),
.mono-window.lyrics-desktop-transparent :deep(.app-shell-content),
.mono-window.lyrics-desktop-transparent :deep(.app-shell-dock) {
  visibility: hidden;
  pointer-events: none;
}

.mono-window.lyrics-open.lyrics-stationary-background:not(.lyrics-transitioning) .app-shell-content-layer > :deep(.app-shell-menu),
.mono-window.lyrics-use-home-background:not(.lyrics-transitioning) .app-shell-content-layer > :deep(.app-shell-content),
.mono-window.lyrics-open:has(.web-wallpaper-editing) .app-shell-content-layer > :deep(.app-shell-content) {
  visibility: hidden;
  pointer-events: none;
}

@media (max-width: 820px) {
  .mono-window,
  .mono-window.sidebar-collapsed {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
  }

}

@media (prefers-reduced-motion: reduce) {
  .mono-window {
    transition: none;
  }
}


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
