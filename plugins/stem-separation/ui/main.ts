import { createApp } from 'vue';
import Page from './components/stem-separation/StemSeparationPage.vue';
import './theme.css';
const app = createApp(Page);
app.mount('#app');
window.addEventListener('pagehide', () => app.unmount(), { once: true });
