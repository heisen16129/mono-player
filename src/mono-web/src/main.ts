import { createApp } from 'vue';
import { createPinia } from 'pinia';
import './styles.css';
import { recordStartupStage } from './plugin-host/startup/state';
import { installFrontendCapture } from './plugins/runtime-log/frontendCapture';

recordStartupStage('frontend-loaded');

const searchParams = new URLSearchParams(window.location.search);
if (!searchParams.has('tray') && !searchParams.has('desktopLyrics')) installFrontendCapture();
if (searchParams.has('tray')) {
  document.documentElement.classList.add('tray-menu-page');
}
if (searchParams.has('desktopLyrics')) {
  document.body.classList.add('desktop-lyrics-page');
}

async function bootstrap() {
  const { default: Root } = searchParams.has('tray')
    ? await import('./plugin-host/tray/components/TrayMenu.vue')
    : searchParams.has('desktopLyrics')
      ? await import('./plugin-host/desktop/components/PluginDesktopLyricsOutlet.vue')
      : await import('./App.vue');
  document.documentElement.dataset.theme ||= 'blueWhite';
  createApp(Root).use(createPinia()).mount('#app');
}

void bootstrap().catch(error => {
  console.error('Unable to load Mono window', error);
  const root = document.getElementById('app');
  if (root) root.textContent = 'Unable to load this window.';
});
