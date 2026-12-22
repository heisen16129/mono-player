<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { isTauri } from '@tauri-apps/api/core';
import { useBaseDialog } from '../../base-dialog/vue';
import { translationLocale } from '../../ui-language/translations';

const props = defineProps<{ mode: 'single' | 'double' | 'hold' | 'mouse'; baseKey: string; keyLabel: string; current: string; canSave: boolean; existingCombos?: string[]; repeatWhileHeld?: boolean; global?: boolean }>();
const emit = defineEmits<{ close: []; save: [shortcut: string, repeatWhileHeld?: boolean, add?: boolean, global?: boolean] }>();
const BaseDialog = useBaseDialog();
const text = (zh: string, en: string) => translationLocale.value === 'zh-CN' ? zh : en;
const titles = {
  single: ['设置单击', 'Set single press'],
  double: ['设置双击', 'Set double press'],
  hold: ['设置长按', 'Set long press'],
  mouse: ['设置鼠标按键', 'Set mouse button'],
} as const;
const title = computed(() => text(titles[props.mode][0], titles[props.mode][1]));
const modifierKeys = ['Ctrl', 'Alt', 'Shift', 'Meta'];
function modifiersOf(shortcut: string) {
  const parts = shortcut.split('+').slice(0, -1);
  return modifierKeys.filter(key => parts.includes(key));
}
const modifiers = ref(modifiersOf(props.current));
const capture = ref<HTMLElement>();
const listening = ref(false);
onMounted(() => capture.value?.focus());

function recordModifiers(event: KeyboardEvent) {
  if (event.key === 'Backspace') {
    event.preventDefault();
    modifiers.value = [];
    return;
  }
  if (!['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return;
  event.preventDefault();
  const pressed = [event.ctrlKey, event.altKey, event.shiftKey, event.metaKey];
  modifiers.value = modifierKeys.filter((_, index) => pressed[index]);
}

const mouseButton = ref(props.current.split('+').at(-1) || 'middle');
const mouseButtons = [
  { value: 'middle', zh: '中键', en: 'Middle button' },
  { value: 'back', zh: '后退侧键', en: 'Back button' },
  { value: 'forward', zh: '前进侧键', en: 'Forward button' },
];
const globalShortcut = ref(props.global ?? false);
const repeatWhileHeld = ref(props.repeatWhileHeld ?? false);
const mainKey = props.current.replace(/^(?:(?:Ctrl|Alt|Shift|Meta)\+)+/i, '') || props.baseKey;
const pending = computed(() => [...modifierKeys.filter(key => modifiers.value.includes(key)),
  props.mode === 'mouse' ? mouseButton.value : mainKey].join('+'));
const duplicate = computed(() => props.existingCombos?.some(
  shortcut => shortcut.toLowerCase() === pending.value.toLowerCase(),
));
const canAdd = computed(() => props.current && pending.value
  && pending.value.toLowerCase() !== props.current.toLowerCase() && !duplicate.value);
</script>

<template>
  <BaseDialog :title="title" :label="title" :close-label="text('关闭', 'Close')" :z-index="240"
    width="min(490px, calc(100vw - 40px))" close-on-overlay
    @close="emit('close')" @keydown.stop @keydown.esc.prevent.stop="emit('close')">
    <template v-if="mode === 'hold' || mode === 'single'" #header-actions>
      <label v-if="mode === 'hold'" class="global-shortcut-preview">
        <input v-model="repeatWhileHeld" type="checkbox" />
        {{ text('持续触发', 'Repeat while held') }}
      </label>
      <label v-else class="global-shortcut-preview">
        <input v-model="globalShortcut" :disabled="!modifiers.length || !isTauri()" type="checkbox" />
        <span>{{ text('全局快捷键', 'Global shortcut') }}</span>
      </label>
    </template>
    <section class="trigger-editor">
      <slot name="action" />
      <div v-if="mode === 'mouse'" class="trigger-capture" role="group" :aria-label="text('鼠标按键', 'Mouse button')">
        <span>{{ text('鼠标按键', 'Mouse button') }}</span>
        <div class="mouse-buttons">
          <button v-for="button in mouseButtons" :key="button.value" type="button"
            class="secondary-button compact" :aria-pressed="mouseButton === button.value"
            @click="mouseButton = button.value">{{ text(button.zh, button.en) }}</button>
        </div>
      </div>
      <p v-if="mode !== 'mouse'">{{ text('只需按修饰键，主键 ' + keyLabel + ' 会自动加入。', 'Press the modifiers. ' + keyLabel + ' is added automatically.') }}</p>
      <div class="trigger-summary">
        <span>{{ text('当前', 'Current') }} <strong>{{ modifiersOf(current).join(' + ') || '—' }}</strong></span>
        <span class="pending-modifiers">{{ text('将保存', 'Pending') }} <strong>{{ modifiers.join(' + ') || '—' }}</strong></span>
      </div>
      <div ref="capture" class="combo-capture" :class="{ listening }" tabindex="0" role="group"
        :aria-label="text('录入修饰键', 'Record modifiers')"
        @focus="listening = true" @blur="listening = false" @keydown="recordModifiers">
        <div class="capture-status">
            <small class="capture-state">{{ listening ? text('正在监听修饰键', 'Listening for modifiers') : text('点击录入修饰键', 'Click to record modifiers') }}</small>
          <small>{{ text('录入预览', 'Preview') }}</small>
        </div>
        <div class="combo-keys" aria-live="polite">
          <kbd>{{ modifiers.join(' + ') || '—' }}</kbd>
          <span aria-hidden="true">+</span>
          <kbd>{{ mode === 'mouse' ? mouseButton : keyLabel }}</kbd>
        </div>
      </div>
      <div class="trigger-buttons">
        <button type="button" @click="emit('close')">{{ text('取消', 'Cancel') }}</button>
        <button v-if="canAdd" type="button" :disabled="!canSave"
          @click="emit('save', pending, mode === 'hold' ? repeatWhileHeld : undefined, true, mode === 'single' && !!modifiers.length && globalShortcut)">{{ text('新增绑定', 'Add binding') }}</button>
        <button type="button" :disabled="!pending || !canSave || duplicate" @click="emit('save', pending, mode === 'hold' ? repeatWhileHeld : undefined, false, mode === 'single' && !!modifiers.length && globalShortcut)">{{ text('保存', 'Save') }}</button>
      </div>
      <p v-if="duplicate" role="status">{{ text('这个组合键已经绑定。', 'This key combination is already assigned.') }}</p>
    </section>
  </BaseDialog>
</template>

<style scoped>
.trigger-editor { display: grid; gap: 14px; padding: 14px 18px 18px; }
.trigger-editor p { margin: 0; color: var(--smw-text-muted); }
.trigger-capture { display: grid; gap: 6px; }
.mouse-buttons { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.mouse-buttons button[aria-pressed="true"] { border-color: #528cf1; background: color-mix(in srgb, #528cf1 18%, var(--smw-bg-input)); }
.global-shortcut-preview {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 20px;
  color: var(--smw-text-body);
  font: var(--smw-font-control);
  cursor: pointer;
}
.global-shortcut-preview input { width: 16px; height: 16px; margin: 0; accent-color: var(--smw-button-primary); }
.trigger-summary { display: flex; flex-wrap: wrap; gap: 10px; color: var(--smw-text-muted); font-size: .82rem; }
.trigger-summary span { padding: 4px 8px; border-radius: 5px; background: var(--smw-bg-input); }
.trigger-summary .pending-modifiers { background: color-mix(in srgb, #528cf1 18%, var(--smw-bg-input)); }
.combo-capture { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--smw-border); border-radius: 10px; background: var(--smw-bg-input); cursor: text; }
.combo-capture:focus-visible { outline: 2px solid #528cf1; outline-offset: 1px; }
.combo-capture.listening { border-color: #528cf1; background: color-mix(in srgb, #528cf1 14%, var(--smw-bg-input)); }
.capture-status { display: flex; justify-content: space-between; gap: 8px; color: var(--smw-text-muted); }
.listening .capture-state::before { content: ''; display: inline-block; inline-size: 6px; block-size: 6px; margin-inline-end: 6px; border-radius: 50%; background: #528cf1; vertical-align: middle; }
.combo-keys { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; text-align: center; }
.combo-keys kbd { font: inherit; font-size: 1.2rem; font-weight: 700; }
.trigger-buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.trigger-buttons button { padding: 5px 10px; border: 1px solid var(--smw-border); border-radius: 6px;
  color: inherit; background: var(--smw-bg-input); }
</style>
