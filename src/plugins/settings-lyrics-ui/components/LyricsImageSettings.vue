<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { LyricsImageControl } from '../../../../packages/plugin-contracts/src/lyrics-style';
import { getLyricsRenderer } from '../../lyrics-renderers/registry';
import { type LyricsImagesAction } from '../../lyrics-renderers/lyricsImages';
import { useLyricsRendererSettings } from '../../lyrics-renderers/useSettings';
import type { PluginConfigField, PluginConfigValue } from '../../../types/plugin';

const props = defineProps<{ packageId: string; styleKey: string; rendererId: string; control: LyricsImageControl;
  sourceField?: PluginConfigField; configure: (key: string, value: PluginConfigValue) => Promise<void> }>();
const { activeRendererConfig, reloadLyricsRendererConfig } = useLyricsRendererSettings();
const assets = ref<{ id: string; url: string; name: string }[]>([]);
const input = ref<HTMLInputElement>();
const busy = ref(false);
const canEdit = ref(false);
const error = ref('');
const previews = computed(() => Array.from({ length: props.control.previewSlots ?? assets.value.length },
  (_, index) => assets.value[index]));

function editImages<T>(operation: LyricsImagesAction<T>) {
  const edit = getLyricsRenderer(props.rendererId)?.withImages;
  if (!edit) throw new Error('Lyrics renderer does not provide image storage');
  return edit(props.control, operation);
}

async function run(operation?: LyricsImagesAction<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (operation) {
      try { await editImages(operation); }
      catch (cause) { error.value = cause instanceof Error ? cause.message : '素材操作失败'; }
      await reloadLyricsRendererConfig(props.rendererId);
    }
    await editImages(async (editor, images) => {
      canEdit.value = editor.canEdit;
      assets.value = await Promise.all(images.map(image => editor.load(image)));
    });
  } catch (cause) { if (!error.value) error.value = cause instanceof Error ? cause.message : '素材操作失败'; }
  finally { busy.value = false; }
}

function chooseSource(value: string) {
  const source = props.control.source;
  if (!source) return;
  if (value === source.custom && !assets.value.length) input.value?.click();
  else void props.configure(source.key, value);
}
function upload(event: Event) {
  const target = event.target as HTMLInputElement;
  const files = Array.from(target.files ?? []);
  target.value = '';
  if (files.length) void run(async editor => { for (const file of files) await editor.add(file, props.control.kind); });
}
function clear() {
  void run(async (editor, images) => {
    for (const image of images) await editor.remove(image.id, props.control.kind);
  });
}
onMounted(() => void run());
</script>

<template>
  <div v-if="sourceField" class="asset-row">
    <span>{{ sourceField.label }}</span>
    <div class="source-options" role="group" :aria-label="sourceField.label">
      <button v-for="option in sourceField.options" :key="option.value" type="button"
        :aria-pressed="activeRendererConfig[sourceField.key] === option.value"
        :disabled="busy || (option.value === control.source?.custom && !assets.length && !canEdit)"
        @click="chooseSource(option.value)">{{ option.label }}</button>
    </div>
  </div>
  <div class="asset-row">
    <span v-if="sourceField">{{ control.label }}预览</span>
    <div class="actions lyrics-asset-actions">
      <button type="button" :disabled="busy || !canEdit" @click="input?.click()">上传{{ control.label }}</button>
      <input ref="input" hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif"
        :multiple="!control.single" :disabled="busy || !canEdit" @change="upload">
      <button type="button" :disabled="busy || !canEdit || !assets.length" @click="clear">清空{{ control.label }}</button>
    </div>
    <div v-if="previews.length" class="pictures" :class="{ slots: control.previewSlots, round: control.round }"
      :style="{ '--preview-columns': Math.min(control.previewSlots ?? 1, 5) }">
      <span v-for="(asset, index) in previews" :key="asset?.id ?? index">
        <img v-if="asset" :src="asset.url" :alt="asset.name">
        <template v-else>{{ index + 1 }}</template>
      </span>
    </div>
    <p v-if="error" role="status">{{ error }}</p>
  </div>
</template>

<style scoped>
@import './lyricsAssetActions.css';
.asset-row { padding: 16px; font: var(--smw-font-body); }
.asset-row + .asset-row { border-top: 1px solid var(--smw-border); }
.actions,.pictures { display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; }
.actions { justify-content:flex-end; }
.asset-row:not(:has(> span)) .actions { margin-top:0; }
.source-options { display:flex; gap:4px; margin-top:10px; padding:3px; border-radius:8px; background:var(--smw-bg-input); }
.source-options button { flex:1 1 0; min-width:0; padding:6px 0; white-space:nowrap; border:1px solid transparent; border-radius:6px; background:transparent; color:inherit; font: var(--smw-font-control); cursor:pointer; }
.source-options button[aria-pressed=true] { border-color:var(--smw-border); background:var(--smw-bg-selected); }
.pictures span { display:grid; place-items:center; width:52px; aspect-ratio:1; overflow:hidden; border-radius:8px; background:var(--smw-bg-selected); color:var(--smw-text-secondary); }
.pictures.slots { display:grid; grid-template-columns:repeat(var(--preview-columns),minmax(0,1fr)); }
.pictures.slots span { width:100%; }
.pictures.round span { border-radius:50%; }
.pictures img { width:100%; height:100%; object-fit:cover; }
</style>
