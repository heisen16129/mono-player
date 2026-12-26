<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Check, Clapperboard } from '@lucide/vue';
import { readSetting } from '../../plugin-host/ui/featureSettings';
import type { StartupStyle, StartupStyleAccess, StartupStyleSnapshot } from './access';
import { getErrorMessage } from '../../utils/error';

const props = defineProps<{ access: StartupStyleAccess }>();
const isEnglish = computed(() => readSetting('locale') === 'en-US');
const items = ref<StartupStyle[]>([]);
const selected = ref('');
const defaultId = ref('');
const pending = ref(true);
const error = ref('');
const failedPreviews = ref(new Set<string>());
function failPreview(url?: string) { if (url) failedPreviews.value.add(url); }
let active = true;
function receive(data: StartupStyleSnapshot) {
  if (!active) return;
  items.value = data.styles.filter(style => style.id !== "auto");
  selected.value = data.selectedId;
  defaultId.value = data.defaultId;
}
async function load() {
  pending.value = true;
  error.value = '';
  try {
    receive(await props.access.list());
  } catch (failure) { if (active) error.value = getErrorMessage(failure); }
  finally { if (active) pending.value = false; }
}
async function choose(id: string) {
  if (pending.value || id === selected.value) return;
  pending.value = true;
  error.value = '';
  try { receive(await props.access.select(id)); }
  catch (failure) { if (active) error.value = getErrorMessage(failure); }
  finally { if (active) pending.value = false; }
}
function title(style: StartupStyle) {
  if (style.builtin && style.id === defaultId.value) return isEnglish.value ? 'Mono default' : 'Mono 默认';
  return style.title;
}
onMounted(load);
onUnmounted(() => { active = false; });
</script>

<template>
  <div class="startup-styles">
    <p v-if="error" role="alert">{{ error }} <button class="retry" type="button" @click="load">{{ isEnglish ? 'Retry' : '重试' }}</button></p>
    <div class="startup-grid" :aria-busy="pending">
      <button v-for="style in items" :key="style.id" type="button" class="startup-card"
        :aria-pressed="selected === style.id" :disabled="pending" @click="choose(style.id)">
        <span class="preview" aria-hidden="true">
          <img v-if="style.previewUrl && !failedPreviews.has(style.previewUrl)" :src="style.previewUrl"
            alt="" loading="lazy" decoding="async" @error="failPreview(style.previewUrl)" />
          <span v-else-if="style.builtin && style.id === defaultId" class="mark">M</span>
          <Clapperboard v-else :size="28" />
          <span v-if="selected === style.id" class="check"><Check :size="14" /></span>
        </span>
        <span class="name">{{ title(style) }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.startup-styles { padding-top: 24px; color: var(--smw-text-primary); }
.retry { padding: 3px 9px; border: 1px solid var(--smw-border); border-radius: 6px; background: var(--smw-bg-panel); color: var(--smw-text-primary); cursor: pointer; }
.retry:hover { background: var(--smw-bg-hover); }
.startup-grid { display: grid; grid-template-columns: repeat(auto-fill, 150px); gap: 28px 38px; }
.startup-card { display: grid; gap: 8px; padding: 0; border: 0; text-align: start; min-width: 0; background: transparent; color: var(--smw-text-primary); cursor: pointer; }
.preview { position: relative; display: grid; place-items: center; height: 100px; background: var(--smw-bg-panel); border-radius: 6px; border: 1px solid var(--smw-border); overflow: hidden; }
.preview img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #05070d; }
.startup-card[aria-pressed=true] .preview { border-color: var(--smw-button-primary); }
.startup-card:hover .preview { background: var(--smw-bg-hover); }
.startup-card:focus-visible { outline: 2px solid var(--smw-text-primary); outline-offset: 4px; }
.mark, .check { display: grid; place-items: center; border-radius: 50%; background: var(--smw-button-primary); color: var(--smw-button-primary-text, white); }
.mark { width: 38px; height: 38px; font-weight: 800; font-size: 21px; }
.check { position: absolute; bottom: 7px; right: 7px; width: 23px; height: 23px; }
.name { overflow-wrap: anywhere; font: var(--smw-font-control); }
</style>
