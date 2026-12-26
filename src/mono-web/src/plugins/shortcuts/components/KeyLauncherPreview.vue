<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Equal, Keyboard, Mouse, MousePointer2, Timer, X } from '@lucide/vue';
import { settingsText } from '../../ui-language/settingsText';
import type {} from '../../base-context-menu';
import { translationLocale, translations } from '../../ui-language/translations';
import { serviceCatalog, refreshRemote, savedBindings, updateBindings, invokeBinding } from '../services/catalog';
import { globalBindingError } from '../services/globalBindings';
import type { ServiceShortcut } from '../types/shortcuts';
import { keyLauncherFunctionIcon } from '../services/keyLauncherFunctionIcons';
import { keyLauncherPresentation } from '../services/keyLauncherChoices';
import { externalPluginIcons } from '../../content/external-pages/runtimeActions';
import { usePluginContext } from '../../remote-client/vue';
import KeyLauncherTriggerDialog from './KeyLauncherTriggerDialog.vue';
import { useBaseDialog } from '../../base-dialog/vue';
import { baseKeyFor, panelKey, rows } from '../utils/keyLauncherLayout';

const ctx = usePluginContext();
const props = defineProps<{ editing: boolean }>();
const BaseContextMenu = ctx['mono.base-context-menu'].component;
const BaseDialog = useBaseDialog();
const t = (key: string) => settingsText('shortcuts.preview.' + key);
const keySymbols = { '=': Equal, '↑': ArrowUp, '↓': ArrowDown, '←': ArrowLeft, '→': ArrowRight } as const;
type CatalogEntry = typeof serviceCatalog.value[number];
type TriggerMode = 'single' | 'double' | 'hold' | 'mouse';
type DraftAction = { actionIcon?: string; actionIconUrl?: string; word?: string; label: string; target: Omit<ServiceShortcut, 'id' | 'shortcut'> };
type TriggerBinding = { mode: TriggerMode; action: DraftAction; shortcut: string; enabled?: boolean; repeatWhileHeld?: boolean; global?: boolean; saved?: ServiceShortcut };
type TriggerBindings = Partial<Record<TriggerMode, TriggerBinding>>;
type DraftBinding = DraftAction & { triggers?: TriggerBindings; combos?: TriggerBinding[] };
const saving = ref(false);
const saveError = ref('');
const failedActionImages = ref(new Set<string>());
function actionImage(url?: string) {
  return url && !failedActionImages.value.has(url) ? url : undefined;
}
function entryLabel(entry: CatalogEntry) {
  return entry.label;
}

function formatShortcut(shortcut: string) {
  return shortcut.replace(/(^|\+)([^+]+)$/, (_, prefix: string, key: string) => {
    const label = rows.flat().find(keyLabel => baseKeyFor(keyLabel).toLowerCase() === key.toLowerCase());
    return prefix + (label ?? key);
  }).replace(/\+(?=.)/g, ' + ');
}
function actionFor(entry: CatalogEntry, params: unknown = {}): DraftAction {
  const label = entryLabel(entry);
  return {
    label, word: firstBindingWord(label), actionIcon: entry.shortcut.icon, actionIconUrl: entry.shortcut.iconUrl,
    target: { pluginId: entry.pluginId, actionId: entry.shortcut.id, serviceId: entry.serviceId, method: entry.method, params },
  };
}
const bindings = computed(() => {
  const result: Record<string, DraftBinding> = {};
  for (const item of savedBindings.value) {
    const key = panelKey(item);
    if (!key) continue;
    const entry = serviceCatalog.value.find(action => item.actionId
      ? action.pluginId === item.pluginId && action.shortcut.id === item.actionId
      : action.serviceId === item.serviceId && action.method === item.method);
    const action = entry ? actionFor(entry, item.params) : { label: item.method, target: item };
    const binding = result[key] ??= { ...action, triggers: {}, combos: [] };
    const trigger: TriggerBinding = { mode: item.trigger && item.trigger !== 'keyboard' ? item.trigger : 'single', action, shortcut: item.shortcut, saved: item, enabled: item.enabled, repeatWhileHeld: item.repeatWhileHeld, global: item.global };
    binding.combos!.push(trigger);
  }
  return result;
});

async function persist(changes: Record<string, DraftBinding | undefined>) {
  if (saving.value) return false;
  const remove = new Set(savedBindings.value.filter(item => {
    const key = panelKey(item);
    return key && Object.hasOwn(changes, key);
  }).map(item => item.id));
  const add: Omit<ServiceShortcut, 'id'>[] = [];
  for (const [key, binding] of Object.entries(changes)) {
    if (!binding) continue;
    const entries = Object.entries(binding.triggers ?? {}) as [TriggerMode, TriggerBinding][];
    entries.push(...(binding.combos ?? []).map(entry => [entry.mode, entry] as [TriggerMode, TriggerBinding]));
    for (const [mode, entry] of entries) {
      const trigger = mode === 'single' ? 'keyboard' : mode;
      const saved = entry.saved;
      const original = bindings.value[key]?.combos?.find(combo => combo.saved === saved);
      if (saved && original?.saved === saved && saved.shortcut === entry.shortcut
        && original.enabled === entry.enabled && original.repeatWhileHeld === entry.repeatWhileHeld
        && Boolean(original.global) === Boolean(entry.global) && original.action === entry.action) {
        remove.delete(saved.id);
        continue;
      }
      add.push({ ...entry.action.target, panelKey: key, trigger, shortcut: entry.shortcut, enabled: entry.enabled, repeatWhileHeld: entry.repeatWhileHeld, global: entry.global });
    }
  }
  saving.value = true;
  saveError.value = '';
  try {
    if (remove.size || add.length) await updateBindings([...remove], add);
    return true;
  } catch (error) {
    saveError.value = String(error);
    return false;
  } finally {
    saving.value = false;
  }
}
const services = computed(() => {
  const groups = new Map<string, { id: string; name: string; featured: boolean; iconWebp?: string; entries: Map<string, CatalogEntry> }>();
  for (const entry of serviceCatalog.value) {
    if (entry.acceptsParameters) continue;
    let group = groups.get(entry.serviceId);
    const featured = !!keyLauncherPresentation(entry.serviceId, entry.method);
    if (!group) {
      const name = translations.scope(entry.pluginId).t('name', entry.pluginName);
      group = { id: entry.serviceId, name, featured, iconWebp: externalPluginIcons.value.get(entry.pluginId ?? ''), entries: new Map() };
      groups.set(entry.serviceId, group);
    }
    group.featured ||= featured;
    if (!group.entries.has(entry.method)) group.entries.set(entry.method, entry);
  }
  return [...groups.values()].sort((a, b) => Number(b.featured) - Number(a.featured));
});
const activeService = computed(() => services.value.find(service => service.id === menu.value?.serviceId));
function hideServiceIcon(event: Event) {
  if (event.currentTarget instanceof HTMLImageElement) event.currentTarget.hidden = true;
}
function showMethods(serviceId: string) {
  if (!menu.value) return;
  menu.value = { ...menu.value, serviceId };
  focusFirstChoice();
}
const panel = ref<HTMLElement | null>(null);
const menu = ref<{ key: string; x: number; y: number; kind: 'actions' | 'picker'; serviceId?: string } | null>(null);
const menuItems = ref<HTMLElement | null>(null);
const announcement = ref('');
const draggingKey = ref<string>();
const dropTarget = ref<string>();
const dragPreview = ref<HTMLElement>();
let drag: { key: string; pointer: number; x: number; y: number; element: HTMLElement } | undefined;
let suppressDragClick = false;

function startDrag(event: PointerEvent, key: string) {
  if (!event.isPrimary) return;
  suppressDragClick = false;
  if (!props.editing || event.button !== 0 || event.pointerType === 'touch' || !bindings.value[key]) return;
  const element = event.currentTarget as HTMLElement;
  drag = { key, pointer: event.pointerId, x: event.clientX, y: event.clientY, element };
  element.setPointerCapture(event.pointerId);
}

function keyAtPointer(event: PointerEvent) {
  const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-key]');
  const key = hit?.dataset.key;
  return hit && panel.value?.contains(hit) && key && key !== drag?.key ? key : undefined;
}

function moveDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return;
  if (!draggingKey.value) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    draggingKey.value = drag.key;
    suppressDragClick = true;
    dismissMenu();
  }
  const bounds = panel.value?.getBoundingClientRect();
  if (bounds && event.clientX >= bounds.left && event.clientX < bounds.right
      && event.clientY >= bounds.top && event.clientY < bounds.bottom) {
    if (!dragPreview.value) {
      const icon = drag.element.querySelector('.key-icon-layer:last-of-type');
      if (icon instanceof HTMLElement) {
        const preview = icon.cloneNode(true) as HTMLElement;
        preview.classList.add('drag-preview');
        preview.style.width = drag.element.offsetWidth + 'px';
        const colors = getComputedStyle(icon);
        for (const property of ['--start', '--end', '--fg']) {
          preview.style.setProperty(property, colors.getPropertyValue(property));
        }
        document.body.append(preview);
        dragPreview.value = preview;
      }
    }
    if (dragPreview.value) {
      dragPreview.value.style.left = event.clientX + 'px';
      dragPreview.value.style.top = event.clientY + 'px';
      dragPreview.value.hidden = false;
    }
  } else if (dragPreview.value) {
    dragPreview.value.hidden = true;
  }
  dropTarget.value = keyAtPointer(event);
}

function endDrag() {
  const previous = drag;
  drag = undefined;
  draggingKey.value = undefined;
  dropTarget.value = undefined;
  dragPreview.value?.remove();
  dragPreview.value = undefined;
  if (previous?.element.hasPointerCapture(previous.pointer)) {
    previous.element.releasePointerCapture(previous.pointer);
  }
}

function finishDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const source = draggingKey.value;
  const target = source && keyAtPointer(event);
  endDrag();
  if (source && target) moveBinding(source, target);
}

function bindingForKey(binding: DraftBinding, key: string): DraftBinding {
  if (!binding.triggers && !binding.combos) return binding;
  const baseKey = baseKeyFor(key);
  const triggers = { ...binding.triggers };
  for (const mode of ['single', 'double', 'hold'] as const) {
    const trigger = triggers[mode];
    if (!trigger) continue;
    const shortcut = trigger.shortcut.slice(0, trigger.shortcut.lastIndexOf('+') + 1) + baseKey;
    triggers[mode] = { ...trigger, shortcut };
  }
  return { ...binding, triggers, combos: binding.combos?.map(trigger => trigger.mode === 'mouse' ? trigger : ({
    ...trigger, shortcut: trigger.shortcut.slice(0, trigger.shortcut.lastIndexOf('+') + 1) + baseKey,
  })) };
}

async function moveBinding(source: string, key: string) {
  const moved = bindings.value[source];
  const replaced = bindings.value[key];
  if (moved) {
    if (!await persist({ [key]: bindingForKey(moved, key), [source]: replaced && bindingForKey(replaced, source) })) return;
    const activeLayer = activeLayers.value[source] ?? 0;
    activeLayers.value[source] = activeLayers.value[key] ?? 0;
    activeLayers.value[key] = activeLayer;
    announcement.value = key + ' · ' + moved.label;
  }
}
onMounted(() => window.addEventListener('blur', endDrag));
onScopeDispose(() => {
  window.removeEventListener('blur', endDrag);
  endDrag();
});
const editor = ref<{ key: string; baseKey: string; binding?: DraftAction; triggers: TriggerBindings; combos: TriggerBinding[] }>();
const editorHeading = ref<HTMLElement>();
const recording = ref<{ mode: TriggerMode; action?: DraftAction; index?: number; original?: TriggerBinding }>();
const selectedTrigger = ref<TriggerMode>();
const displayedAction = computed(() => selectedTrigger.value
  ? editor.value?.triggers[selectedTrigger.value]?.action
  : editor.value?.binding);
const text = (zh: string, en: string) => translationLocale.value === 'zh-CN' ? zh : en;

function triggerSummary(mode: TriggerMode) {
  const entries = editor.value?.combos.filter(entry => entry.mode === mode) ?? [];
  if (entries.length === 1) return formatShortcut(entries[0].shortcut);
  if (entries.length > 1) return text(entries.length + ' 条绑定', entries.length + ' bindings');
  return t('unbound');
}
const triggers = [
  { mode: 'single', zh: '单击', en: 'Single press', icon: Keyboard },
  { mode: 'double', zh: '双击', en: 'Double press', icon: MousePointer2 },
  { mode: 'hold', zh: '长按', en: 'Long press', icon: Timer },
  { mode: 'mouse', zh: '鼠标', en: 'Mouse button', icon: Mouse },
] as const;

const activeLayers = ref<Record<string, number>>({});
let lastWheel = 0;
let swipe: { key: string; x: number; y: number } | undefined;
const keyLayers = computed(() => Object.fromEntries(Object.entries(bindings.value)
  .map(([key, binding]): [string, { id: string; action: DraftAction }[]] => {
  const configured = triggers.flatMap(({ mode }) => {
    if (binding.combos) return binding.combos.flatMap((entry, index) =>
      entry.mode === mode && entry.enabled !== false ? [{ id: 'combo-' + index, action: entry.action }] : []);
    const entry = binding.triggers?.[mode];
    return entry && entry.enabled !== false ? [{ id: mode, action: entry.action }] : [];
  });
  if (!configured.length) return [key, [{ id: 'main', action: binding }]];
  const split = ((activeLayers.value[key] ?? 0) % configured.length) + 1;
  return [key, [...configured.slice(split), ...configured.slice(0, split)]];
})));

function keyArrow(event: KeyboardEvent, key: string, direction: number) {
  if ((keyLayers.value[key]?.length ?? 0) < 2 || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
  event.preventDefault();
  cycleLayer(key, direction);
}

function cycleLayer(key: string, direction: number) {
  const count = keyLayers.value[key]?.length ?? 0;
  if (count < 2) return;
  activeLayers.value[key] = ((activeLayers.value[key] ?? 0) + count + direction) % count;
  announcement.value = key + ' · ' + keyLayers.value[key].at(-1)?.action.label;
}

function wheelLayers(event: WheelEvent, key: string) {
  if ((keyLayers.value[key]?.length ?? 0) < 2 || event.ctrlKey) return;
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (!delta) return;
  event.preventDefault();
  event.stopPropagation();
  const now = performance.now();
  if (lastWheel && now - lastWheel < 180) return;
  lastWheel = now;
  cycleLayer(key, Math.sign(delta));
}

function startLayerSwipe(event: TouchEvent, key: string) {
  const touch = event.touches[0];
  swipe = event.touches.length === 1 && (keyLayers.value[key]?.length ?? 0) > 1
    ? { key, x: touch.clientX, y: touch.clientY } : undefined;
}

function finishLayerSwipe(event: TouchEvent, key: string) {
  const start = swipe;
  swipe = undefined;
  if (start?.key !== key || event.type === 'touchcancel') return;
  const touch = event.changedTouches[0];
  if (!touch) return;
  const dx = touch.clientX - start.x;
  if (Math.abs(dx) < 20 || Math.abs(dx) <= Math.abs(touch.clientY - start.y)) return;
  event.preventDefault();
  cycleLayer(key, dx < 0 ? 1 : -1);
}
function recordFirst(mode: TriggerMode) {
  const index = editor.value?.combos.findIndex(entry => entry.mode === mode);
  recordKey(mode, index === -1 ? undefined : index);
}

function recordKey(mode: TriggerMode, index?: number) {
  const draft = editor.value;
  if (!draft) return;
  selectedTrigger.value = mode;
  const original = draft.combos[index ?? -1];
  recording.value = { mode, index, original, action: original?.action };
}

function closeRecording() {
  recording.value = undefined;
  void nextTick(() => editorHeading.value?.focus());
}

function saveRecording(shortcut: string, repeatWhileHeld?: boolean, add = false, global = false) {
  const draft = editor.value;
  const current = recording.value;
  if (!draft || !current?.action) return;
  const binding = { ...(add ? undefined : current.original), mode: current.mode, action: current.action, shortcut, repeatWhileHeld, global };
  draft.combos[add ? draft.combos.length : current.index ?? draft.combos.length] = binding;
  closeRecording();
}


function editKey(key: string) {
  if (saving.value) return;
  saveError.value = '';
  const binding = bindings.value[key];
  const baseKey = baseKeyFor(key);
  const triggers: TriggerBindings = { ...binding?.triggers };
  const combos = [...(binding?.combos ?? [])];
  editor.value = { key, baseKey, binding, triggers, combos };
  selectedTrigger.value = (Object.keys(triggers) as TriggerMode[]).find(mode => triggers[mode]?.enabled !== false)
    ?? combos[0]?.mode;
  recording.value = undefined;
  dismissMenu();
  void nextTick(() => editorHeading.value?.focus());
}

function closeEditor() {
  if (saving.value) return;
  recording.value = undefined;
  const key = editor.value?.key;
  dismissMenu();
  editor.value = undefined;
  if (key) focusKey(key);
}

watch(() => props.editing, editing => {
  if (!editing) {
    endDrag();
    closeEditor();
  }
});

async function saveEditor() {
  const draft = editor.value;
  if (!draft) return;
  const action = Object.values(draft.triggers)[0]?.action ?? draft.combos[0]?.action;
  if (!await persist({ [draft.key]: action && { ...action, triggers: draft.triggers, combos: draft.combos } })) return;
  announcement.value = draft.key + ' · ' + (action?.label ?? t('unbound'));
  closeEditor();
}

async function clearEditor() {
  if (editor.value && await persist({ [editor.value.key]: undefined })) closeEditor();
}

function focusKey(key: string) {
  void nextTick(() => panel.value?.querySelector<HTMLButtonElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true }));
}

function openMenu(event: MouseEvent, key: string, kind: 'actions' | 'picker') {
  void refreshRemote.value?.();
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const atPointer = event.type === 'contextmenu' && (event.clientX !== 0 || event.clientY !== 0);
  menu.value = { key, x: atPointer ? event.clientX : rect.left, y: atPointer ? event.clientY : rect.bottom, kind };
  focusFirstChoice();
}

function focusFirstChoice() {
  void nextTick(() => menuItems.value?.querySelector<HTMLButtonElement>('button[data-option], button[role=menuitem]')?.focus({ preventScroll: true }));
}

async function activateKey(event: MouseEvent, key: string) {
  if (suppressDragClick && event.detail !== 0) {
    suppressDragClick = false;
    return;
  }
  if (props.editing || !bindings.value[key]) editKey(key);
  else if (event.detail === 0) openMenu(event, key, 'actions');
  else {
    const action = keyLayers.value[key]?.at(-1)?.action;
    const binding = bindings.value[key];
    const trigger = [...Object.values(binding.triggers ?? {}), ...(binding.combos ?? [])]
      .find(entry => entry.action === action && entry.enabled !== false);
    if (!trigger?.saved) return;
    saveError.value = '';
    try {
      await invokeBinding(trigger.saved);
    } catch (error) {
      saveError.value = String(error);
    }
  }
}

function openPicker() {
  if (!menu.value) return;
  menu.value = { ...menu.value, kind: 'picker', serviceId: undefined };
  focusFirstChoice();
}

function dismissMenu(restoreFocus = false) {
  const key = menu.value?.key;
  menu.value = null;
  if (restoreFocus && key) {
    if (editor.value) void nextTick(() => (recording.value
      ? document.getElementById('key-launcher-trigger-action')
      : editorHeading.value)?.focus());
    else focusKey(key);
  }
}

function handleMenuKey(event: KeyboardEvent) {
  if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault();
    dismissMenu(true);
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const buttons = Array.from(menuItems.value?.querySelectorAll('button') ?? []);
  const index = buttons.findIndex(button => button === document.activeElement);
  buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
}

watch(() => !!menu.value, (open, _, onCleanup) => {
  if (!open) return;
  function onOutside(event: PointerEvent) {
    if (event.target instanceof Node && !menuItems.value?.contains(event.target)) dismissMenu();
  }
  document.addEventListener('pointerdown', onOutside, true);
  onCleanup(() => document.removeEventListener('pointerdown', onOutside, true));
});

function firstBindingWord(label: string) {
  if (typeof Intl.Segmenter === 'function') {
    const words = new Intl.Segmenter(translationLocale.value, { granularity: 'word' }).segment(label);
    for (const word of words) if (word.isWordLike) return word.segment;
  }
  return label.match(/\p{Script=Han}{1,2}|[\p{L}\p{N}]+/u)?.[0];
}

async function apply(entry?: CatalogEntry) {
  const key = menu.value?.key;
  if (!key) return;
  if (entry) {
    if (!activeService.value?.entries.has(entry.method)) return;
    const binding = actionFor(entry);
    if (editor.value?.key === key) {
      if (recording.value) recording.value.action = binding;
      else if (selectedTrigger.value && editor.value.triggers[selectedTrigger.value]) {
        editor.value.triggers[selectedTrigger.value] = { ...editor.value.triggers[selectedTrigger.value]!, action: binding };
      } else editor.value.combos.push({ mode: 'single', action: binding, shortcut: baseKeyFor(key) });
      dismissMenu();
      void nextTick(() => (recording.value ? panel.value?.ownerDocument.getElementById('key-launcher-trigger-action') : editorHeading.value)?.focus());
      return;
    }
    if (!await persist({ [key]: { ...binding, combos: [{ mode: 'single', action: binding, shortcut: baseKeyFor(key) }] } })) return;
  } else if (!await persist({ [key]: undefined })) return;
  announcement.value = key + ' · ' + (bindings.value[key]?.label || t('unbound'));
  dismissMenu(true);
}
</script>

<template>
  <section ref="panel" class="key-preview"
    @keydown="editing && $event.stopPropagation()"
    @auxclick="editing && $event.stopPropagation()"
    @dragstart.prevent>
    <div class="keys">
      <ul v-for="row in rows" :key="row[0]" class="key-row"
        :class="{ 'direction-row': row.includes('PgUp') || row.includes('↑') || row.includes('↓') }">
        <li v-for="key in row" :key="key" class="tile"
          :class="{ 'drag-origin': draggingKey === key, 'drop-target': dropTarget === key, 'space-tile': key === 'Space' }">
          <button
            type="button"
            class="key"
            :class="{ empty: !bindings[key] }"
            :data-key="key"
            :aria-label="key + ' · ' + (keyLayers[key]?.at(-1)?.action.label || t('unbound'))"
            :title="keyLayers[key]?.map(({ action }) => action.label).join(' / ')"
            @pointerdown="startDrag($event, key)"
            @pointermove="moveDrag"
            @pointerup="finishDrag"
            @pointercancel="endDrag"
            @lostpointercapture="endDrag"
            @wheel="wheelLayers($event, key)"
            @touchstart.passive="startLayerSwipe($event, key)"
            @touchend="finishLayerSwipe($event, key)"
            @touchcancel="finishLayerSwipe($event, key)"
            @keydown.left="keyArrow($event, key, -1)"
            @keydown.right="keyArrow($event, key, 1)"
            aria-haspopup="menu"
            :aria-expanded="menu?.key === key"
            @click="activateKey($event, key)"
            @contextmenu.prevent.stop="editKey(key)"
          >
            <span class="cap" :class="{ stacked: keyLayers[key]?.length > 1 }">
              <span v-if="bindings[key]?.combos?.some(entry => entry.global && entry.enabled !== false)"
                class="global-binding-mark" :title="text('全局快捷键', 'Global shortcut')">{{ text('全', 'G') }}</span>
              <span v-for="({ id, action }, index) in keyLayers[key]" :key="id" class="key-icon-layer"
                :style="{ '--stack-offset': index - (keyLayers[key].length - 1) / 2 }" aria-hidden="true">
                <img v-if="actionImage(action.actionIconUrl)" :key="action.actionIconUrl"
                  class="key-action-image" :src="action.actionIconUrl" alt="" draggable="false" referrerpolicy="no-referrer"
                  @error="failedActionImages.add(action.actionIconUrl!)" />
                <span v-else-if="keyLauncherFunctionIcon(action.actionIcon)" class="icon">
                  <component :is="keyLauncherFunctionIcon(action.actionIcon)" />
                </span>
                <span v-else class="cap-word">{{ action.word || firstBindingWord(action.label) || key }}</span>
              </span>
              <kbd :class="{ corner: bindings[key] }">
                <component v-if="!bindings[key] && key in keySymbols" :is="keySymbols[key as keyof typeof keySymbols]"
                  class="key-symbol" :stroke-width="3" :aria-label="key" />
                <template v-else>{{ key }}</template>
              </kbd>
            </span>
            <span class="caption">{{ keyLayers[key]?.at(-1)?.action.label || t('unbound') }}</span>
          </button>
          <button v-if="editing && bindings[key]" class="remove-key-binding" type="button" :disabled="saving"
            :aria-label="text('清除键位绑定', 'Clear key binding') + ' ' + key"
            @click="persist({ [key]: undefined })">
          </button>
        </li>
      </ul>
      <p v-if="editing" class="preview-hint layout-hint">{{ text('拖动图标调整位置，右键编辑键位。', 'Drag icons to rearrange them or right-click to edit.') }}</p>
    </div>
    <p v-if="saveError && !editor" class="preview-hint" role="alert">{{ saveError }}</p>
    <p v-if="globalBindingError && !editor" class="preview-hint" role="alert">{{ globalBindingError }}</p>
    <Teleport to="body">
      <BaseDialog v-if="editor" :label="text('编辑键位', 'Edit key') + ' ' + editor.key"
        :close-label="text('关闭', 'Close')" :z-index="200" width="min(720px, calc(100vw - 40px))"
        close-on-overlay @close="closeEditor" @keydown.esc.prevent.stop="closeEditor">
        <template #header>
          <div class="editor-title">
            <span class="editor-title-icon" aria-hidden="true">
              <img v-if="actionImage(displayedAction?.actionIconUrl)" :key="displayedAction?.actionIconUrl"
                :src="displayedAction?.actionIconUrl" alt=""
                referrerpolicy="no-referrer" @error="failedActionImages.add(displayedAction!.actionIconUrl!)" />
              <component v-else :is="keyLauncherFunctionIcon(displayedAction?.actionIcon) ?? Keyboard" :size="20" />
            </span>
            <div class="editor-title-text">
              <h3 ref="editorHeading" class="editor-heading" tabindex="-1">{{ text('编辑 ' + editor.key + ' 键绑定', 'Edit ' + editor.key + ' binding') }}</h3>
              <small>{{ text('选择动作并设置触发按键', 'Choose an action and its trigger') }}</small>
            </div>
          </div>
        </template>
        <section id="key-launcher-editor" class="key-editor">
          <div v-if="selectedTrigger && editor.combos.some(entry => entry.mode === selectedTrigger)" class="combo-list">
            <template v-for="(combo, index) in editor.combos" :key="combo.mode + combo.shortcut"><div v-if="combo.mode === selectedTrigger" class="editor-action binding-row">
              <span v-if="combo.global" class="global-binding-mark"
                :title="text('全局快捷键', 'Global shortcut')">{{ text('全', 'G') }}</span>
              <div class="editor-action-name">
                <strong>{{ formatShortcut(combo.shortcut) }}</strong>
                <small>{{ combo.action.label }}</small>
              </div>
              <div class="editor-action-buttons">
                <button class="editor-unbind" type="button"
                  :aria-label="text('移除', 'Remove') + ' ' + combo.shortcut"
                  @click="editor.combos.splice(index, 1)">{{ text('移除', 'Remove') }}</button>
                <button type="button" @click="recordKey(combo.mode, index)">{{ text('编辑', 'Edit') }}</button>
              </div>
            </div></template>
          </div>
          <div v-else class="editor-action">
            <div class="editor-action-name">
              <small>{{ text('绑定动作', 'Assigned action') }}</small>
              <strong>{{ displayedAction?.label || t('unbound') }}</strong>
            </div>
            <div class="editor-action-buttons">
              <button type="button" @click="selectedTrigger && !displayedAction ? recordKey(selectedTrigger) : openMenu($event, editor.key, 'picker')">
                {{ displayedAction ? text('更换动作', 'Change action') : text('选择动作', 'Choose action') }}
              </button>
              <button v-if="bindings[editor.key]" class="editor-unbind" type="button" @click="clearEditor">{{ text('解绑', 'Unbind') }}</button>
            </div>
          </div>
          <div class="editor-trigger-section">
            <h4>{{ text('触发方式', 'Trigger') }}</h4>
            <div class="editor-triggers">
              <div v-for="trigger in triggers" :key="trigger.mode" class="trigger-tile">
              <button type="button"
                :aria-pressed="selectedTrigger === trigger.mode"
                :class="{ 'is-bound': editor.combos.some(entry => entry.mode === trigger.mode) }"
                :title="text('左键选择，右键设置', 'Click to select, right-click to configure')"
                @click="selectedTrigger = trigger.mode"
                @contextmenu.prevent.stop="recordFirst(trigger.mode)"
                @keydown.shift.f10.prevent.stop="recordFirst(trigger.mode)">
                <span class="trigger-icon"><component :is="trigger.icon" :size="15" aria-hidden="true" /></span>
                <strong>{{ text(trigger.zh, trigger.en) }}</strong>
                <small>{{ triggerSummary(trigger.mode) }}</small>
              </button>
              <button v-if="editor.combos.some(entry => entry.mode === trigger.mode)" type="button" class="trigger-clear"
                :aria-label="text('清空' + trigger.zh + '绑定', 'Clear ' + trigger.en + ' bindings')"
                @click="editor.combos = editor.combos.filter(entry => entry.mode !== trigger.mode)">
                <X :size="11" aria-hidden="true" />
              </button>
              </div>
            </div>
          </div>
          <p v-if="saveError" role="alert">{{ saveError }}</p>
          <div class="editor-buttons">
            <button type="button" @click="closeEditor">{{ text('取消', 'Cancel') }}</button>
            <button type="button" :disabled="saving || (!bindings[editor.key] && !editor.combos.length && !Object.keys(editor.triggers).length)" @click="saveEditor">{{ text('保存', 'Save') }}</button>
          </div>
        </section>
      </BaseDialog>
      <KeyLauncherTriggerDialog v-if="editor && recording" :key="recording.mode + ':' + (recording.index ?? 'new')"
        :mode="recording.mode" :base-key="editor.baseKey"
        :key-label="editor.key" :current="recording.original?.shortcut ?? ''"
        :existing-combos="editor.combos.filter((_, index) => index !== recording?.index && _.mode === recording?.mode).map(combo => combo.shortcut)"
        :global="recording.original?.global" :repeat-while-held="recording.original?.repeatWhileHeld" :can-save="Boolean(recording.action)" @close="closeRecording" @save="saveRecording">
        <template #action>
          <div class="editor-action">
            <button class="trigger-action-name" type="button" aria-haspopup="menu"
              :aria-label="text('更换动作', 'Change action') + ' · ' + (recording.action?.label || t('unbound'))"
              @click="openMenu($event, editor.key, 'picker')">
              {{ recording.action?.label || t('unbound') }}
            </button>
            <button id="key-launcher-trigger-action" type="button" aria-haspopup="menu"
              @click="openMenu($event, editor.key, 'picker')">
              {{ recording.action ? text('更换动作', 'Change action') : text('选择动作', 'Choose action') }}
            </button>
          </div>
        </template>
      </KeyLauncherTriggerDialog>
      <BaseContextMenu
        v-if="menu"
        :key="menu.kind + (menu.serviceId ?? '')"
        :x="menu.x" :y="menu.y"
        :min-width="menu.kind === 'picker' ? '308px' : '148px'"
      >
        <div id="key-launcher-context-menu" ref="menuItems" role="presentation" @keydown.stop="handleMenuKey">
          <template v-if="menu.kind === 'actions'">
            <button type="button" role="menuitem" @click="editKey(menu.key)">{{ text('编辑绑定', 'Edit binding') }}</button>
          </template>
          <template v-else>
            <div class="picker-header">
              <kbd>{{ menu.key }}</kbd>
              <div>
                <strong>{{ t(bindings[menu.key] ? 'replace' : 'add') }}</strong>
                <span>{{ t('currentBinding') }}：{{ bindings[menu.key]?.label || t('unbound') }}</span>
              </div>
              <button class="picker-close" type="button" :aria-label="text('关闭', 'Close')"
                :title="text('关闭', 'Close')" @click="dismissMenu(true)">
                <X :size="16" aria-hidden="true" />
              </button>
            </div>
            <div v-if="menu.serviceId" class="picker-step picker-methods">
              <div class="picker-navigation">
                <button type="button" @click="openPicker">‹ {{ t('services') }}</button>
                <strong :title="menu.serviceId">{{ activeService?.name || menu.serviceId }} · {{ t('methods') }}</strong>
              </div>
              <div v-if="activeService" class="binding-choices method-choices" role="group" :aria-label="t('methods')">
                <button
                  v-for="entry in activeService.entries.values()" :key="entry.method"
                  type="button" role="menuitem" class="binding-option" data-option
                  :data-method="entry.method"
                  :title="entry.method + ' ' + entry.signatures.join(' / ')"
                  @click="apply(entry)"
                >
                  <img v-if="actionImage(entry.shortcut.iconUrl)" :key="entry.shortcut.iconUrl"
                    class="service-icon" :src="entry.shortcut.iconUrl" alt="" referrerpolicy="no-referrer"
                    @error="failedActionImages.add(entry.shortcut.iconUrl!)" />
                  <span class="option-text">
                    <span>{{ entryLabel(entry) }}</span>
                    <small v-if="entryLabel(entry) !== entry.method">{{ entry.method }}</small>
                  </span>
                </button>
              </div>
              <p v-else class="picker-empty">{{ t('noServices') }}</p>
            </div>
            <template v-else>
              <div class="picker-step-title">{{ t('services') }}</div>
              <p v-if="!services.length" class="picker-empty">{{ t('noServices') }}</p>
              <div v-else class="binding-choices" role="group" :aria-label="t('services')">
                <button
                  v-for="service in services" :key="service.id"
                  class="binding-option"
                  type="button" role="menuitem" data-option
                  :data-service="service.id" :title="service.id"
                  @click="showMethods(service.id)"
                >
                  <img v-if="service.iconWebp" :key="service.iconWebp" class="service-icon"
                    :src="'data:image/webp;base64,' + service.iconWebp" alt="" @error="hideServiceIcon" />
                  <span class="option-text"><span>{{ service.name }}</span><small>{{ service.id }}</small></span>
                </button>
              </div>
            </template>
          </template>
        </div>
      </BaseContextMenu>
    </Teleport>
    <span class="sr-only" role="status">{{ announcement }}</span>
  </section>
</template>

<style scoped>
.drag-origin { opacity: .45; }
.drag-preview { position: fixed; z-index: 121; transform: translate(-50%, -50%); opacity: .9; }
.drag-preview[hidden] { display: none; }
.drop-target .cap { outline: 2px solid #528cf1; outline-offset: 2px; }
.key-editor { padding: 14px 18px 18px; display: grid; gap: 16px; }
.editor-heading { margin: 0; font-size: 1rem; }
.editor-title, .editor-action-buttons { display: flex; align-items: center; gap: 10px; }
.editor-title-icon { display: grid; place-items: center; flex: 0 0 36px; height: 36px;
  border: 1px solid var(--smw-border); border-radius: 9px; background: var(--smw-bg-input); }
.editor-title-icon > span { display: grid; place-items: center; }
.editor-title-icon img, .editor-title-icon :deep(svg) { width: 20px; height: 20px; }
.editor-title-icon > span :deep(svg) { fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
.editor-title-text { display: grid; gap: 3px; }
.editor-title-text small { color: var(--smw-text-muted); }
.editor-action, .editor-buttons { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.editor-action { padding: 10px; background: var(--smw-bg-input); border-radius: 8px; }
.editor-action-name { display: grid; gap: 4px; overflow-wrap: anywhere; }
.editor-action-name small { color: var(--smw-text-muted); }
.editor-buttons { justify-content: flex-end; }
.key-editor button, .editor-action button { padding: 5px 10px; color: inherit;
  border: 1px solid var(--smw-border); border-radius: 6px; background: var(--smw-bg-input); }
.editor-action .trigger-action-name { padding: 3px 0; border-color: transparent; background: transparent;
  font-weight: 600; text-align: start; overflow-wrap: anywhere; }
.trigger-action-name:hover { text-decoration: underline; }
.editor-trigger-section { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--smw-border); }
.combo-list { display: grid; gap: 6px; max-height: 180px; overflow: auto; }
.combo-list:has(.global-binding-mark) { gap: 10px; padding-block-start: 9px; padding-inline-start: 7px; }
.editor-trigger-section h4 { margin: 0; }
.editor-triggers { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px; }
.trigger-tile { position: relative; min-width: 0; }
.trigger-tile > button:first-child { display: grid; width: 100%; height: 100%; justify-items: start; align-content: start; gap: 5px; min-height: 88px; padding: 9px 10px; text-align: start; border-radius: 9px; }
.key-editor .trigger-clear { position: absolute; inset-block-start: 6px; inset-inline-end: 6px; display: grid; place-items: center; width: 20px; height: 20px; padding: 0; border-radius: 50%; color: var(--smw-text-body); cursor: pointer; }
.key-editor .trigger-clear:is(:hover, :focus-visible) { color: #fff; border-color: #b83c49; background: #b83c49; }
.editor-triggers button.is-bound { border-color: color-mix(in srgb, var(--smw-button-primary) 45%, var(--smw-border)); background: color-mix(in srgb, var(--smw-button-primary) 12%, var(--smw-bg-input)); }
.editor-triggers button[aria-pressed="true"] { border-color: var(--smw-button-primary); box-shadow: inset 0 0 0 1px var(--smw-button-primary); }
.trigger-icon { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 6px; background: color-mix(in srgb, var(--smw-button-primary) 18%, var(--smw-bg-input)); }
.key-editor .editor-unbind { color: #ee8e8e; }
.editor-triggers small { overflow-wrap: anywhere; color: var(--smw-text-muted); }
.binding-row { position: relative; }
.global-binding-mark { position: absolute; z-index: 1; inset-block-start: 0; inset-inline-start: 0; transform: translate(-30%, -50%); padding: 0 5px; border: 1px solid var(--smw-bg-panel); border-radius: 999px; background: var(--smw-button-primary); color: var(--smw-button-primary-ink, #fff); font-size: 10px; line-height: 14px; }
.cap > .global-binding-mark { inset-block-start: 3px; }
.editor-triggers .is-bound small { padding: 2px 5px; border: 1px solid color-mix(in srgb, var(--smw-button-primary) 35%, var(--smw-border)); border-radius: 4px; background: var(--smw-bg-input); color: var(--smw-text-body); font-weight: 600; line-height: 1.2; }
.key-preview {
  container-type: inline-size;
  min-height: 0;
  padding: 18px clamp(8px, 2vw, 24px) 14px;
  overflow: auto;
  color: var(--smw-text);
}
.keys {
  position: relative;
  --tile: min(64px, 7.45cqw);
  --gap: min(10px, 0.9cqw);
  margin-block: 4px 18px;
}
.key-row { position: relative; display: flex; justify-content: center; gap: var(--gap); margin: 0; padding: 0; list-style: none; }
.key-row + .key-row { margin-top: 9px; }
.key-row.direction-row:not(:has([data-key="PgUp"])) { display: grid; grid-template-columns: repeat(11, var(--tile)); }
.key-row:has([data-key="Z"]) > .tile:not(:has(> :is([data-key="←"], [data-key="↓"], [data-key="→"]))) {
  transform: translateX(calc((var(--tile) + var(--gap)) / 2));
}
.tile { width: var(--tile); --start: #609cff; --end: #2d65de; --fg: #fff; }
.tile:has(> .remove-key-binding) { position: relative; }
.remove-key-binding { position: absolute; z-index: 2; inset-block-start: 3px; inset-inline-end: 0; transform: translate(30%, -50%); display: grid; place-items: center; box-sizing: border-box; width: 19px; height: 19px; padding: 0; line-height: 0; border: 1px solid var(--smw-bg-panel); border-radius: 50%; background: #b83c49; color: white; cursor: pointer; }
.remove-key-binding::before { content: ''; position: absolute; inset: 0; margin: auto; width: 8px; height: 2px; border-radius: 1px; background: currentColor; }
.remove-key-binding:is(:hover, :focus-visible) { background: #962634; }
.tile:has(> :is([data-key="PgUp"], [data-key="PgDn"], [data-key="→"], [data-key="↑"], [data-key="↓"], [data-key="←"])) {
  position: absolute;
  inset-inline-end: max(0px, calc((100% - 12 * var(--tile) - 11 * var(--gap)) / 2));
}
.tile:has(> :is([data-key="↑"], [data-key="↓"])) {
  margin-inline-end: calc(var(--tile) + var(--gap));
}
.tile:has(> [data-key="←"]) {
  margin-inline-end: calc(2 * (var(--tile) + var(--gap)));
}
.key {
  appearance: none; display: grid; justify-items: center; gap: 4px;
  width: 100%; padding: 0; border: 0; background: none; color: inherit; cursor: pointer;
}
.key:disabled { cursor: default; }
.cap {
  position: relative; display: grid; place-items: center; width: 100%; aspect-ratio: 1;
  border-radius: 29%; border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  background: color-mix(in srgb, currentColor 7%, transparent);
}
.space-tile { width: calc(5 * var(--tile) + 4 * var(--gap)); }
.space-tile .cap { aspect-ratio: auto; height: var(--tile); border-radius: min(18px, 2cqw); }
.space-tile .key-icon-layer { width: var(--tile); margin-inline: auto; }
.key:not(:disabled):hover .cap { background: color-mix(in srgb, currentColor 13%, transparent); }
.key[aria-expanded="true"] .cap, .key:focus-visible .cap { outline: 2px solid #528cf1; outline-offset: 1px; }
.icon {
  width: 76%; aspect-ratio: 1; display: grid; place-items: center; color: var(--fg);
  border-radius: 25%; border: 1px solid #ffffff79;
  background: linear-gradient(150deg, var(--start), var(--end));
  box-shadow: inset 0 1px 2px #ffffffa0, 0 2px 4px #23213933;
}
.icon :deep(svg) {
  width: 62%; height: 62%; fill: none; stroke: currentColor; stroke-width: 1.75;
  stroke-linecap: round; stroke-linejoin: round;
}
kbd { font: 700 clamp(9px, 1.55cqw, 16px)/1 "Segoe UI", sans-serif; }
.key-symbol { display: block; width: 1em; height: 1em; }
.corner {
  position: absolute; right: 7%; bottom: 6%; color: #fff; font-size: clamp(7px, 1cqw, 10px);
  text-shadow: 0 1px 3px #101010;
}
.key-icon-layer { display: grid; place-items: center; width: 100%; pointer-events: none; }
.stacked .key-icon-layer { position: absolute; inset: 0;
  transform: translate(calc(var(--stack-offset) * 7%), calc(var(--stack-offset) * 6%));
  transition: transform 150ms ease-out; }
.key:has(.stacked) { touch-action: pan-y; }
@media (prefers-reduced-motion: reduce) { .stacked .key-icon-layer { transition: none; } }
.stacked .key-icon-layer > :is(.icon, .key-action-image, .cap-word) { width: 63%; }
.stacked .cap-word { aspect-ratio: 1; display: grid; place-items: center; border-radius: 25%;
  background: var(--smw-bg-input); border: 1px solid var(--smw-border); }
.key-action-image { width: 76%; aspect-ratio: 1; object-fit: contain; }
.cap-word {
  max-width: 82%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: clamp(8px, 1.5cqw, 14px); font-weight: 650;
}
.caption {
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: clamp(8px, 1.3cqw, 11px); font-weight: 600;
}
.empty .caption { color: var(--smw-text-muted); font-weight: 500; }
.teal { --start: #4adbaa; --end: #00a37c; }
.indigo { --start: #9a94ff; --end: #5551d4; }
.coral { --start: #ff8c88; --end: #e54349; }
.amber { --start: #ffcd68; --end: #ec8a27; }
.slate { --start: #737988; --end: #393e4a; }
.neutral { --start: #faf8f8; --end: #dcdce5; --fg: #34333f; }
.preview-hint { margin: 0; color: var(--smw-text-muted); text-align: center; font-size: 12px; }
.layout-hint { margin-top: 12px; }
@container (min-width: 650px) {
  .layout-hint { position: absolute; inset-inline-start: calc(50% + 2.5 * var(--tile) + 3 * var(--gap)); inset-inline-end: 1ch; bottom: 22px; margin: 0; text-align: center; }
}
#key-launcher-context-menu { display: grid; min-width: 0; }
.picker-header {
  display: flex; align-items: center; gap: 9px; padding: 7px 8px 10px;
  border-bottom: 1px solid var(--smw-border-soft); color: var(--smw-text-primary);
}
.picker-header kbd {
  padding: 6px 8px; border: 1px solid var(--smw-border-soft); border-radius: 6px;
  font-size: 13px;
}
.picker-header div { display: grid; gap: 2px; font-size: 12px; }
.picker-header span { color: var(--smw-text-secondary); }
.picker-header .picker-close { margin-inline-start: auto; align-self: start; display: grid;
  place-items: center; width: 28px; height: 28px; padding: 0; }
.picker-empty { margin: 0; padding: 10px; color: var(--smw-text-secondary); font-size: 12px; }
.binding-choices {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px;
  max-height: min(280px, 46vh); padding: 5px 0 2px; overflow: auto; overscroll-behavior: contain;
}
.binding-choices .binding-option { gap: 7px; padding-inline: 6px; }
.picker-step-title, .picker-navigation { padding: 5px 7px 0; font-size: 12px; color: var(--smw-text-secondary); }
.picker-navigation { display: flex; align-items: center; gap: 5px; min-width: 0; }
.picker-navigation button { flex: none; padding-inline: 5px; min-height: 26px; }
.picker-navigation strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.method-choices { grid-template-columns: minmax(0, 1fr); }
.service-icon { flex: 0 0 20px; width: 20px; height: 20px; object-fit: contain; border-radius: 5px; }
.option-text { display: grid; min-width: 0; gap: 1px; }
.option-text span, .option-text small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.option-text small { font-size: 10px; color: var(--smw-text-secondary); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
