<script setup lang="ts">
import { useLayoutPanel } from '../../plugin-host/ui/context';
import { useSlotOutlet } from '../ui-slots/renderer';
import RecoveryWindowControls from '../window-controls-ui/recovery';
import { lyricsHostBackgroundOutletKey } from '../lyrics-background/outlet';
const WindowControls = useSlotOutlet();
import { computed, provide } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { useThemeResource } from '../../composables/useBackgroundResource';
import PackageThemeVideo from './components/PackageThemeVideo.vue';

// Both background consumers render the slot owned by this shell.
provide(lyricsHostBackgroundOutletKey, WindowControls);

const player = usePlayerStore();
const theme = computed(() => player.customThemes.find(theme => theme.id === player.theme));
const packageArtwork = computed(() => theme.value?.variables['--smw-shell-package-artwork'] === '1');
const startupLightBackdrop = computed(() => theme.value?.variables['--smw-shell-backdrop'] === 'startupLight');
const sharedWindowBackground = computed(() => startupLightBackdrop.value || theme.value?.variables['--smw-shell-shared-background'] === '1');
const themeBackground = useThemeResource(() => theme.value?.id || '', 'background', () => theme.value?.background || '');
const themeStill = useThemeResource(() => theme.value?.id || '', 'preview', () => theme.value?.preview || '', () => packageArtwork.value);
const themeVideo = computed(() => packageArtwork.value ? theme.value?.variables['--smw-shell-package-video'] || '' : '');
const cssImage = (url: string) => url ? `url(${JSON.stringify(url)})` : 'none';
const themeStyle = computed(() => ({
  '--smw-theme-bg-image': cssImage(themeVideo.value ? themeStill.value : themeBackground.value),
  '--smw-package-theme-still': cssImage(themeStill.value),
}));

const layoutState = useLayoutPanel();
defineProps<{
  ready: boolean;
  startupActive?: boolean;
  hasThemeBackground: boolean;
  lyricsDesktopTransparent: boolean;
  lyricsOpen: boolean;
  lyricsTransitioning: boolean;
}>();

</script>

<template>
  <main
    class="mono-window"
    :style="themeStyle"
    :class="{
      'sidebar-collapsed': layoutState?.sidebarCollapsed,
      'lyrics-open': lyricsOpen || lyricsTransitioning,
      'lyrics-closing': !lyricsOpen && lyricsTransitioning,
      'lyrics-desktop-transparent': lyricsDesktopTransparent,
      'has-theme-background': hasThemeBackground && !packageArtwork,
      'package-theme-background': packageArtwork,
      'startup-light-backdrop': startupLightBackdrop,
      'shared-window-background': sharedWindowBackground,
    }"
  >
    <PackageThemeVideo
      v-if="ready && !startupActive && !lyricsDesktopTransparent && themeVideo"
      :key="themeVideo"
      :source="themeVideo"
    />
    <Teleport to="body" :disabled="!startupActive">
      <WindowControls
        v-if="ready || startupActive"
        name="shell.window-controls"
        :slot-props="{ class: startupActive ? 'floating-window-controls startup-window-controls' : 'floating-window-controls' }"
      >
        <RecoveryWindowControls v-if="startupActive" class="floating-window-controls startup-window-controls" />
      </WindowControls>
    </Teleport>
    <slot name="overlays"></slot>

    <aside class="app-shell-menu">
      <slot name="menu"></slot>
    </aside>

    <section class="app-shell-content">
      <slot name="content"></slot>
    </section>

    <section class="app-shell-dock">
      <slot name="dock"></slot>
    </section>
  </main>
</template>

<style>
.mono-wallpaper-mode .floating-window-controls {
  display: none;
}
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
  background: transparent !important;
}

.mono-window.lyrics-desktop-transparent::before,
.mono-window.lyrics-desktop-transparent::after {
  display: none;
}

.mono-window.lyrics-desktop-transparent .app-shell-menu,
.mono-window.lyrics-desktop-transparent .app-shell-content,
.mono-window.lyrics-desktop-transparent .app-shell-dock {
  visibility: hidden;
  pointer-events: none;
}

.mono-window.lyrics-open:not(.lyrics-closing) > .app-shell-menu {
  visibility: hidden;
  pointer-events: none;
}

.app-shell-menu {
  position: relative;
  z-index: 1;
  grid-row: 1;
  grid-column: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  contain: layout style;
}

.mono-window.sidebar-collapsed:not(.lyrics-open) .app-shell-menu {
  z-index: 20;
  overflow: visible;
}

.app-shell-content {
  position: relative;
  z-index: 1;
  grid-row: 1;
  grid-column: 2;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  contain: layout paint style;
}

.app-shell-dock {
  position: relative;
  z-index: 30;
  grid-row: 2;
  grid-column: 1 / -1;
  min-width: 0;
  min-height: var(--player-height);
}

:slotted(.app-startup-loading) {
  grid-row: 1 / 3;
  grid-column: 1 / -1;
}

@media (max-width: 820px) {
  .mono-window,
  .mono-window.sidebar-collapsed {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .app-shell-menu,
  .app-shell-content,
  .app-shell-dock {
    grid-column: 1;
  }

  .app-shell-menu {
    grid-row: 1;
  }

  .app-shell-content {
    grid-row: 2;
  }

  .app-shell-dock {
    grid-row: 3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mono-window {
    transition: none;
  }
}

</style>
