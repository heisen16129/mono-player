import { initializeHost } from './mono';
import { createApp, nextTick } from 'vue';
import App from './App.vue';
import { installListCoverVisibilityRecovery } from './covers';
import { installIconFontWatch } from './ui/iconFont';
import './style.css';
import './mono-theme.css';


// 必须在 mount 之前：探针要抢到 WebF 字体懒加载的「第一个请求者」位置，
// 那是唯一会在字体到货后被重排的节点。详见 ui/iconFont.ts。
installIconFontWatch();
installListCoverVisibilityRecovery();

initializeHost().then(mono => {
  const app = createApp(App); app.mount('#app');
  void nextTick().then(() => mono.presented()).catch(error => console.warn('Plugin presentation unavailable', error));
  window.addEventListener('pagehide', () => { app.unmount(); void mono.close().catch(() => {}); }, { once: true });
}).catch(error => { document.querySelector('#app')!.textContent = error.message; });
