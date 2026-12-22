<script setup lang="ts">
import { settingsText } from '../../plugins/ui-language/settingsText';
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import { Check, ChevronDown } from '@lucide/vue';

const props = defineProps<{
  options: readonly { id: string; name: string; isDefault?: boolean; disabled?: boolean }[];
  label: string;
  value: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ change: [value: string] }>();
const trigger = ref<HTMLButtonElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const opened = ref(false);
const menuId = useId();
const selectedName = computed(() => props.options.find(option => option.id === props.value)?.name ?? props.value);
const enabledOptions = () => [...(menu.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];

function close() {
  menu.value?.hidePopover();
}

function open() {
  if (props.disabled) return;
  if (menu.value?.matches(':popover-open')) { close(); return; }
  const rect = trigger.value!.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom - 12;
  const above = rect.top - 12;
  const height = Math.max(0, Math.min(240, Math.max(below, above)));
  const openBelow = below >= height || below >= above;
  Object.assign(menu.value!.style, {
    left: `${rect.left}px`, width: `${rect.width}px`, maxHeight: `${height}px`,
    top: openBelow ? `${rect.bottom + 6}px` : 'auto',
    bottom: openBelow ? 'auto' : `${window.innerHeight - rect.top + 6}px`,
  });
  menu.value!.showPopover();
  const options = enabledOptions();
  const selected = options.find(option => option.getAttribute('aria-checked') === 'true') ?? options[0];
  (selected ?? menu.value)?.focus({ preventScroll: true });
  selected?.scrollIntoView({ block: 'nearest' });
}

function select(value: string) {
  emit('change', value);
  close();
  trigger.value?.focus({ preventScroll: true });
}

function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close();
    trigger.value?.focus({ preventScroll: true });
    return;
  }
  const buttons = enabledOptions();
  if (!buttons.length) return;
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  let next = index;
  if (event.key === 'ArrowDown') next = (index + 1) % buttons.length;
  else if (event.key === 'ArrowUp') next = index <= 0 ? buttons.length - 1 : index - 1;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = buttons.length - 1;
  else return;
  event.preventDefault();
  buttons[next]?.focus();
}

function onToggle(event: Event) {
  opened.value = (event as ToggleEvent).newState === 'open';
}

onBeforeUnmount(close);
watch(() => props.disabled, disabled => { if (disabled) close(); });
</script>

<template>
  <button ref="trigger" class="device-trigger" :class="{ 'compact-trigger': !$slots.default }" type="button"
    :disabled="disabled" :aria-label="label" aria-haspopup="menu" :aria-expanded="opened" :aria-controls="menuId"
    @click="open" @keydown.down.prevent="open">
    <slot>
      <span class="trigger-value" :title="selectedName">{{ selectedName }}</span>
      <ChevronDown :size="14" aria-hidden="true" />
    </slot>
  </button>
  <div :id="menuId" ref="menu" class="device-menu" popover="auto" role="menu" tabindex="-1" :aria-label="label" @toggle="onToggle" @keydown="keydown" @pointerdown.stop>
    <button v-for="option in options" :key="option.id" class="device-option" :class="{ selected: value === option.id }"
      type="button" role="menuitemradio" :aria-checked="value === option.id" :disabled="option.disabled" @click="select(option.id)">
      <span>{{ option.name }}<small v-if="option.isDefault">{{ settingsText('system.default') }}</small></span>
      <Check v-if="value === option.id" :size="14" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.device-trigger {
  display: block;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: var(--button-radius, 8px);
  background: transparent;
  text-align: left;
  font: var(--smw-font-control);
  cursor: pointer;
}
.compact-trigger {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 14px;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
  color: var(--smw-text-primary);
}
.compact-trigger:not(:disabled):hover { background: var(--smw-bg-hover); }
.device-trigger:focus-visible, .device-option:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: -2px; }
.device-trigger:disabled, .device-option:disabled { opacity: .55; cursor: default; }
.trigger-value { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.device-menu {
  position: fixed;
  right: auto;
  box-sizing: border-box;
  margin: 0;
  padding: 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--smw-border);
  border-radius: var(--smw-overlay-radius, 10px);
  background: var(--smw-bg-workspace);
  color: var(--smw-text-body);
  box-shadow: 0 10px 30px rgb(0 0 0 / 16%);
}
.device-option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 14px;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 36px;
  padding: 9px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--smw-text-body);
  font: var(--smw-font-control);
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.device-option + .device-option { margin-top: 3px; }
.device-option:hover, .device-option:focus-visible { background: var(--smw-bg-hover); }
.device-option.selected { background: var(--smw-bg-selected); color: var(--smw-text-primary); }
.device-option small { display: block; margin-top: 3px; font: var(--smw-font-caption); color: var(--smw-text-secondary); }
</style>
