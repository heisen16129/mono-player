<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import SettingsOptionSelect from '../../components/settings/SettingsOptionSelect.vue';
import { translations } from '../ui-language/translations';
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { useNotifications } from '../notifications/composables/useNotifications';
import { computed, ref, useId, watch } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { openSelectedDesktopLyrics, closeDesktopLyrics, isDesktopLyricsVisible } from './services/desktopLyricsOptions';
import { defaultDesktopAppearance, normalizeDesktopAppearance, saveDesktopAppearance, type DesktopAppearance } from './services/desktopLyricsAppearance';
import type { PanelSnapshot } from '../ui-settings/panelSnapshot';
import { useDesktopStyles } from './styles';
const props = defineProps<{ snapshot: PanelSnapshot<DesktopAppearance>; visible: PanelSnapshot<boolean> }>();
const styles = useDesktopStyles();
const desktopLyricsStyles = computed(() => styles.entries.value.map(style => ({
  id: style.value, name: translations.scope('mono.desktop-lyrics.styles').t(style.value, style.label),
})));
const appearance = ref({ ...defaultDesktopAppearance });
const sliderId = useId();
const sliders = [
  { key: 'scale', label: 'size', min: .75, max: 1.5 },
  { key: 'opacity', label: 'opacity', min: .2, max: 1 },
] as const;
function resetAppearance(key: 'scale' | 'opacity') {
  appearance.value[key] = defaultDesktopAppearance[key];
  void updateAppearance();
}
const selectedStyle = computed({ get: () => styles.resolve(appearance.value.style).value, set: value => { appearance.value.style = value; } });
const desktopVisible = computed(() => props.visible.value.value ?? false);
watch(props.snapshot.value, value => { if (value) appearance.value = normalizeDesktopAppearance(value); }, { immediate: true });
const lockBusy = ref(false);
async function toggleLock() {
  if (lockBusy.value) return;
  lockBusy.value = true;
  try {
    const next = { ...appearance.value, locked: !appearance.value.locked };
    await props.snapshot.write(async () => { await saveDesktopAppearance(ctx, next); return next; });
    appearance.value = next;
  } catch (cause) { notify(String(cause), 'error'); }
  finally { lockBusy.value = false; }
}
async function updateAppearance() {
  const next = normalizeDesktopAppearance(appearance.value);
  try { await props.snapshot.write(async () => { await saveDesktopAppearance(ctx, next); return next; }); }
  catch (cause) { notify(String(cause), 'error'); }
}
const { notify } = useNotifications();
const player = usePlayerStore();
const busy = ref(false);
async function run() {
  if (busy.value) return;
  busy.value = true;
  try {
    const playback = player.requirePlayback();
    await props.visible.write(async () => {
      if (await isDesktopLyricsVisible(playback)) await closeDesktopLyrics(playback);
      else await openSelectedDesktopLyrics(playback);
      return isDesktopLyricsVisible(playback);
    });
  }
  catch (cause) { notify(cause instanceof Error ? cause.message : String(cause), 'error'); }
  finally { busy.value = false; }
}
</script>
<template>
  <details class="desktop-setting" open>
    <summary>{{ settingsText('desktop.lyrics') }}</summary>
    <div class="desktop-options">
      <div class="settings-switches">
        <button type="button" class="settings-switch" role="switch" :aria-checked="desktopVisible" :disabled="busy || !player.getPlaybackService()" @click="run">{{ settingsText('desktop.lyrics') }}</button>
        <button type="button" class="settings-switch" role="switch" :aria-checked="appearance.locked" :disabled="lockBusy || !player.getPlaybackService()" @click="toggleLock">{{ settingsText('lock.desktop.lyrics') }}</button>
      </div>
      <div class="appearance-control">
        <span>{{ settingsText('style') }}</span>
        <SettingsOptionSelect :options="desktopLyricsStyles" :value="selectedStyle" :label="settingsText('style')"
          @change="value => { selectedStyle = value; updateAppearance(); }" />
      </div>
      <p v-if="appearance.locked">{{ settingsText('dragging.is.locked.use.the.unlock.button.on.desktop.lyrics.to.enable.dragging') }}</p>
      <div v-for="slider in sliders" :key="slider.key" class="appearance-range">
        <label :for="sliderId + slider.key">{{ settingsText(slider.label) }}</label>
        <input :id="sliderId + slider.key" v-model.number="appearance[slider.key]" type="range" :min="slider.min"
          :max="slider.max" step="0.05"
          :style="{ '--range-fill': ((appearance[slider.key] - slider.min) / (slider.max - slider.min) * 100) + '%' }"
          :aria-valuetext="Math.round(appearance[slider.key] * 100) + '%'" @input="updateAppearance">
        <output :for="sliderId + slider.key">{{ Math.round(appearance[slider.key] * 100) }}%</output>
        <button type="button" class="appearance-reset" :disabled="appearance[slider.key] === defaultDesktopAppearance[slider.key]"
          :aria-label="settingsText('reset') + ' ' + settingsText(slider.label)" @click="resetAppearance(slider.key)">
          <span aria-hidden="true">↺</span>
        </button>
      </div>
    </div>
  </details>
</template>
<style scoped>
.desktop-setting{min-width:0;border:1px solid var(--smw-border);border-radius:8px}
.desktop-options{display:grid;gap:9px}
.appearance-control{display:grid;grid-template-columns:minmax(58px, 100px) minmax(0,1fr);align-items:center;gap:9px;min-height:36px;font:var(--smw-font-body);color:var(--smw-text-primary)}
.appearance-range {
  display: grid;
  grid-template-columns: minmax(58px, 100px) minmax(24px, 1fr) 4ch 24px;
  align-items: center;
  min-height: 42px;
  box-sizing: border-box;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
}
.appearance-range input {
  appearance: none;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 8px;
  margin: 0;
  border: 1px solid var(--smw-border);
  border-radius: 999px;
  background: linear-gradient(to right, var(--smw-button-primary) 0 var(--range-fill), var(--smw-bg-panel) var(--range-fill) 100%);
}
.appearance-range input::-webkit-slider-thumb {
  appearance: none;
  width: 15px;
  height: 15px;
  border: 0;
  border-radius: 50%;
  background: var(--smw-button-primary);
}
.appearance-range input::-moz-range-thumb {
  width: 15px;
  height: 15px;
  border: 0;
  border-radius: 50%;
  background: var(--smw-button-primary);
}
.appearance-range output { text-align: end; font-variant-numeric: tabular-nums; }
.appearance-range .appearance-reset {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 50%;
  color: var(--smw-text-secondary);
}
.appearance-reset:not(:disabled):hover { border-color: var(--smw-button-primary); }
button{padding:8px 10px;max-width:100%;border:1px solid var(--smw-border);border-radius:8px;background:var(--smw-bg-input);color:var(--smw-text-body);font:var(--smw-font-control);cursor:pointer}
button:hover:not(:disabled){background:var(--smw-bg-hover)}
button:disabled{opacity:.5;cursor:default}
button:focus-visible,input:focus-visible{outline:2px solid var(--smw-button-primary);outline-offset:2px}
p{margin:0;font:var(--smw-font-caption);color:var(--smw-text-secondary)}
</style>
