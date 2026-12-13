import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import PluginDesktopLyricsOutlet from './plugin-host/desktop/components/PluginDesktopLyricsOutlet.vue';
import TrayMenu from './plugin-host/tray/components/TrayMenu.vue';
import './styles.css';
import { recordStartupStage } from './plugin-host/startup/state';
import { installFrontendCapture } from './plugins/runtime-log/frontendCapture';

recordStartupStage('frontend-loaded');

const searchParams = new URLSearchParams(window.location.search);
if (!searchParams.has('tray') && !searchParams.has('desktopLyrics')) installFrontendCapture();
if (searchParams.has('tray')) {
  document.documentElement.classList.add('tray-menu-page');
}
const Root = searchParams.has('tray') ? TrayMenu : searchParams.has('desktopLyrics') ? PluginDesktopLyricsOutlet : App;
if (searchParams.has('desktopLyrics')) {
  document.body.classList.add('desktop-lyrics-page');
}

function bootstrap() {
  document.documentElement.dataset.theme ||= 'blueWhite';
  createApp(Root).use(createPinia()).mount('#app');
}

bootstrap();
