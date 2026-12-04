<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { translations } from '../ui-language/translations';
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { useNotifications } from '../notifications/composables/useNotifications';
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { openSelectedDesktopLyrics, closeDesktopLyrics, isDesktopLyricsVisible } from './services/desktopLyricsOptions';
import { subscribeDesktopAppearance, defaultDesktopAppearance, loadDesktopAppearance, normalizeDesktopAppearance, saveDesktopAppearance } from './services/desktopLyricsAppearance';
import { useDesktopStyles } from './styles';
const styles = useDesktopStyles();
const desktopLyricsStyles = styles.entries;
const appearance = ref({ ...defaultDesktopAppearance });
const selectedStyle = computed({ get: () => styles.resolve(appearance.value.style).value, set: value => { appearance.value.style = value; } });
const desktopVisible = ref(false);
const lockBusy = ref(false);
let visibilityTimer: ReturnType<typeof setInterval> | undefined;
let appearanceUnlisten: (()=>void) | undefined;
let disposed = false;
let appearanceRevision = 0;
async function refreshVisibility() {
  const playback=player.getPlaybackService();
  if (!busy.value && playback) desktopVisible.value = await isDesktopLyricsVisible(playback);
}
async function toggleLock() {
  if (lockBusy.value) return;
  lockBusy.value = true;
  try {
    const next = { ...appearance.value, locked: !appearance.value.locked };
    await saveDesktopAppearance(ctx, next);
    appearance.value = next;
  } catch (cause) { notify(String(cause), 'error'); }
  finally { lockBusy.value = false; }
}
async function updateAppearance() {
  try { await saveDesktopAppearance(ctx, { ...appearance.value }); }
  catch (cause) { notify(String(cause), 'error'); }
}
const { notify } = useNotifications();
const player = usePlayerStore();
const busy = ref(false);
async function run() {
  if (busy.value) return;
  busy.value = true;
  try {
    if (await isDesktopLyricsVisible(player.getPlaybackService()!)) await closeDesktopLyrics(player.getPlaybackService()!);
    else await openSelectedDesktopLyrics(player.requirePlayback());
    desktopVisible.value = await isDesktopLyricsVisible(player.getPlaybackService()!);
  }
  catch (cause) { notify(cause instanceof Error ? cause.message : String(cause), 'error'); }
  finally { busy.value = false; }
}
onMounted(async () => {
  appearanceUnlisten = await subscribeDesktopAppearance(ctx, value => {
    if (disposed) return;
    appearanceRevision++;
    appearance.value = normalizeDesktopAppearance(value);
  });
  if (disposed) { appearanceUnlisten(); return; }
  await refreshVisibility();
  if (disposed) return;
  visibilityTimer = setInterval(() => { void refreshVisibility().catch(() => {}); }, 1000);
  const revision = appearanceRevision;
  try {
    const value = await loadDesktopAppearance(ctx);
    if (!disposed && revision === appearanceRevision) appearance.value = value;
  }
  catch (cause) { notify(String(cause), 'error'); }
});
onBeforeUnmount(() => { disposed = true; appearanceUnlisten?.(); clearInterval(visibilityTimer); });
</script>
<template>
  <details class="desktop-setting" open>
    <summary>{{ settingsText('desktop.lyrics') }}</summary>
    <div class="desktop-options">
      <div class="actions">
        <button class="toggle-button" :aria-pressed="desktopVisible" :disabled="busy || !player.getPlaybackService()" @click="run"><span>{{ settingsText('desktop.lyrics') }}</span><i aria-hidden="true" /></button>
        <button class="toggle-button" :aria-pressed="appearance.locked" :disabled="lockBusy || !player.getPlaybackService()" @click="toggleLock"><span>{{ settingsText('lock.desktop.lyrics') }}</span><i aria-hidden="true" /></button>
      </div>
      <label class="appearance-control"><span>{{ settingsText('style') }}</span><select v-model="selectedStyle" @change="updateAppearance"><option v-for="style in desktopLyricsStyles" :key="style.value" :value="style.value">{{ translations.scope('mono.desktop-lyrics.styles').t(style.value, style.label) }}</option></select></label>
      <p v-if="appearance.locked">{{ settingsText('dragging.is.locked.use.the.unlock.button.on.desktop.lyrics.to.enable.dragging') }}</p>
      <label class="appearance-control"><span>{{ settingsText('size') }}</span><input v-model.number="appearance.scale" type="range" min="0.75" max="1.5" step="0.05" @input="updateAppearance" /><output>{{ Math.round(appearance.scale * 100) }}%</output></label>
      <label class="appearance-control"><span>{{ settingsText('opacity') }}</span><input v-model.number="appearance.opacity" type="range" min="0.2" max="1" step="0.05" @input="updateAppearance" /><output>{{ Math.round(appearance.opacity * 100) }}%</output></label>
    </div>
  </details>
</template>
<style scoped>
.desktop-setting{min-width:0;border:1px solid var(--smw-border);border-radius:8px}
.desktop-options{display:grid;gap:12px}
.appearance-control{display:grid;grid-template-columns:104px minmax(0,1fr) 42px;align-items:center;gap:10px;min-height:36px;font:var(--smw-font-body);color:var(--smw-text-body)}
.appearance-control input[type=range]{width:100%;min-width:0;margin:0;accent-color:var(--smw-button-primary)}
.appearance-control output{text-align:right;font-variant-numeric:tabular-nums}
.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.toggle-button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:38px;text-align:center;color:var(--smw-text-secondary);font:var(--smw-font-control);transition:background 150ms ease,border-color 150ms ease,box-shadow 150ms ease}
.toggle-button i{display:none}
button,select{padding:8px 10px;max-width:100%;border:1px solid var(--smw-border);border-radius:8px;background:var(--smw-bg-input);color:var(--smw-text-body);font:var(--smw-font-control);cursor:pointer}
button:hover:not(:disabled){background:var(--smw-bg-hover)}
button:disabled{opacity:.5;cursor:default}
button:focus-visible,select:focus-visible{outline:2px solid var(--smw-button-primary);outline-offset:2px}
p{margin:0;font:var(--smw-font-caption);color:var(--smw-text-secondary)}
</style>

