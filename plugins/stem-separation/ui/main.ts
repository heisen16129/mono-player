import { createApp, nextTick } from 'vue';
import { themedPage } from './api';
import Page from './components/stem-separation/StemSeparationPage.vue';
import './theme.css';
const app = createApp(Page);
app.mount('#app');
void themedPage.then(async client => {
  await nextTick();
  await client.request('page.presented', {});
}).catch(error => console.warn('Plugin presentation unavailable', error));
window.addEventListener('pagehide', () => app.unmount(), { once: true });
