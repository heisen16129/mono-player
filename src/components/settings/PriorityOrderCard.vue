<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed, inject, ref, shallowRef, watch, onMounted, onScopeDispose } from 'vue';
import { SOURCES_SERVICE } from '../../plugin-host/ui/context';
import type {} from '../../plugins/sources/events';
import type { SourceKind, SourceProvider } from '../../../packages/plugin-contracts/src/sources';
import { resolveLocale } from '../../plugins/ui-language/i18n';

import { usePluginContext } from '../../plugins/remote-client/vue';
import { useNotifications } from '../../plugins/notifications/composables/useNotifications';
const props = defineProps<{ capability?: SourceKind; namespace: string }>();
const providers = ref<SourceProvider[]>([]);
const sources = inject(SOURCES_SERVICE, undefined);
const field = props.capability === 'music' ? 'musicSearchProviderOrder'
  : props.capability === 'lyrics' ? 'lyricsSearchProviderOrder' : 'localLyricFormatOrder';

const ctx = usePluginContext();
const settingsLoading = ctx['mono.settings-loading'];
const { notify } = useNotifications();
const namespace = props.namespace;
const saved = shallowRef<string[]>([]);
const ready = ref(false);
let active = true;
let pending: Promise<void> = Promise.resolve();
let committed: string[] = [];
let refreshVersion = 0;
async function refreshProviders() {
  if (!props.capability) return;
  const version = ++refreshVersion;
  const service = sources?.value;
  if (!service) { providers.value = []; return; }
  try {
    const list = await service.listSources({ capability: props.capability });
    if (active && version === refreshVersion) providers.value = list;
  } catch (error) { if (active && version === refreshVersion) notify(String(error), 'error'); }
}
const stop = props.capability ? ctx.on('mono/sources/changed', () => { void refreshProviders(); }) : undefined;
if (props.capability && sources) watch(sources, () => { void refreshProviders(); });
onMounted(async () => {
  const refresh = refreshProviders();
  try {
    const value = (await settingsLoading.read(namespace) as Record<string, string[]> | undefined)?.[field];
    await refresh;
    if (active) { committed = saved.value = value ?? []; ready.value = true; }
  } catch (error) { if (active) notify(String(error), 'error'); }
});
const stopSettings = settingsLoading.subscribe((changed, patch) => {
  if (!active || changed !== namespace) return;
  const value = (patch as Record<string, string[]>)[field];
  if (!value) return;
  if (saved.value === committed) saved.value = value;
  committed = value;
});
onScopeDispose(() => { active = false; stop?.(); stopSettings(); });
function save(order: string[]) {
  const next = [...order];
  saved.value = next;
  pending = pending.then(async () => {
    const result = (await settingsLoading.update(namespace, { [field]: next }) as Record<string, string[]>)[field];
    committed = result ?? next;
    if (saved.value === next) saved.value = committed;
    if (active && props.capability && next.length === 0) await refreshProviders();
  }).catch(error => {
    if (saved.value === next) saved.value = committed;
    if (active) notify(String(error), 'error');
  });
}
const defaults = ['lrc', 'yrc', 'qrc', 'krc', 'trans', 'txt'];
const dragging = ref('');
const draft = ref<string[] | null>(null);
const formats = ref<HTMLElement>();
const floating = ref({ x: 0, y: 0, width: 0, height: 0, offsetX: 0, offsetY: 0, index: 0, font: '' });
const providerNames = computed(() => new Map(providers.value.map(provider => [provider.pluginId ?? provider.id, provider.name])));
const providerOrder = computed(() => [...new Set([...saved.value.filter(id => providerNames.value.has(id)), ...providerNames.value.keys()])]);
const order = computed(() => draft.value ?? (props.capability ? providerOrder.value : saved.value.length ? saved.value : defaults));
function itemLabel(id: string) { return props.capability ? providerNames.value.get(id) ?? id : '.' + id; }
function saveOrder(order: string[]) {
  save(props.capability ? [...order, ...saved.value.filter(id => !providerNames.value.has(id))] : order);
}
const labels = computed(() => {
  const locale = resolveLocale(readSetting('locale'));
  if (props.capability) {
    const music = props.capability === 'music';
    if (locale === 'ja-JP') return [music ? '音源検索の優先順位' : '歌詞検索の優先順位', '', '初期値に戻す'];
    if (locale === 'en-US') return [music ? 'Music search priority' : 'Lyrics search priority', '', 'Reset'];
    return [music ? '搜索音源优先级' : '搜索歌词优先级', '', '恢复默认'];
  }
  if (locale === 'ja-JP') return ['ローカル歌詞ファイルの優先順位', '左から順に選択します。ドラッグして並べ替えできます。', '初期値に戻す'];
  if (locale === 'en-US') return ['Local lyrics file priority', 'Files are selected from left to right. Drag to reorder.', 'Reset'];
  return ['本地歌词文件格式优先级', '同名歌词文件从左到右依次选用，可拖动排序。', '恢复默认'];
});
function start(event: PointerEvent, format: string) {
  if (!ready.value || event.button !== 0) return;
  event.preventDefault();
  dragging.value = format;
  draft.value = [...order.value];
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  floating.value = { x: rect.left, y: rect.top, width: rect.width, height: rect.height, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, index: order.value.indexOf(format) + 1, font: getComputedStyle(event.currentTarget as HTMLElement).font };
  formats.value?.setPointerCapture(event.pointerId);
}
function move(event: PointerEvent) {
  if (!dragging.value) return;
  floating.value.x = event.clientX - floating.value.offsetX;
  floating.value.y = event.clientY - floating.value.offsetY;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-lyric-format]');
  if (!target || !formats.value?.contains(target)) return;
  const next = [...order.value];
  const from = next.indexOf(dragging.value);
  const to = next.indexOf(target.dataset.lyricFormat ?? '');
  if (from < 0 || to < 0 || from === to) return;
  next.splice(from, 1);
  next.splice(to, 0, dragging.value);
  draft.value = next;
}
function finish(commit: boolean) {
  if (!dragging.value) return;
  if (commit && draft.value && JSON.stringify(draft.value) !== JSON.stringify(props.capability ? providerOrder.value : saved.value)) saveOrder(draft.value);
  dragging.value = '';
  draft.value = null;
}
</script>

<template>
  <details class="priority-setting" open>
    <summary>{{ labels[0] }}</summary>
    <div class="priority-body">
      <div v-if="ready" ref="formats" @pointermove="move" @pointerup="finish(true)" @pointercancel="finish(false)" @lostpointercapture="finish(false)">
        <p v-if="capability && !order.length">暂无可用的搜索插件</p>
        <TransitionGroup name="format" tag="div" class="formats" :class="{ sorting: dragging !== '' }">
        <button v-for="(format, index) in order" :key="format" type="button" :data-lyric-format="format" :class="{ dragging: dragging === format }" :aria-label="`${index + 1}: ${itemLabel(format)}`" @pointerdown.stop="start($event, format)"><span>{{ index + 1 }}</span> {{ itemLabel(format) }} <span aria-hidden="true">⠿</span></button>
        <button key="reset" type="button" :disabled="!ready" class="reset" @click="save(capability ? [] : defaults)">{{ labels[2] }}</button>
        </TransitionGroup>
      </div>
    </div>
  </details>
  <Teleport to="body">
    <div v-if="dragging" class="floating-format" :style="{ left: `${floating.x}px`, top: `${floating.y}px`, width: `${floating.width}px`, height: `${floating.height}px`, font: floating.font }"><span>{{ floating.index }}</span> {{ itemLabel(dragging) }} <span aria-hidden="true">⠿</span></div>
  </Teleport>
</template>

<style scoped>
.priority-setting { min-width: 0; padding: 12px; border: 1px solid var(--smw-border); border-radius: 12px; background: var(--smw-bg-panel); }
summary { position: relative; padding-right: 20px; list-style: none; color: var(--smw-text-primary); font: var(--smw-font-section-title); cursor: pointer; }
summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.priority-setting[open] > summary::after { content: '▾'; }
.priority-body { margin-top: 14px; }
.formats { display: flex; flex-wrap: wrap; gap: 6px; }
.sorting .format-move { transition: transform 180ms cubic-bezier(.2,.8,.2,1); }
@media (prefers-reduced-motion: reduce) { .format-move { transition: none; } }
button { box-sizing: border-box; min-height: 34px; border: 1px solid var(--smw-border); border-radius: 8px; background: transparent; color: inherit; padding: 6px 8px; font: var(--smw-font-control); cursor: pointer; }
.formats button[data-lyric-format] { cursor: grab; touch-action: none; user-select: none; }
.formats button.dragging { opacity: .6; cursor: grabbing; }
.floating-format { position: fixed; z-index: 2147483647; pointer-events: none; box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 4px; border: 1px solid var(--smw-border); border-radius: 8px; background: var(--smw-bg, var(--bg-color, #f7faff)); color: var(--smw-text, inherit); box-shadow: 0 6px 18px #0003; font: var(--smw-font-control); transform: scale(1.04); }
.formats button[data-lyric-format]:active { cursor: grabbing; }
.formats span { opacity: .55; }
</style>
