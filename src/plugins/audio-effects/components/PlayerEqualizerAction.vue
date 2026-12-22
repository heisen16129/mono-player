<script setup lang="ts">
import { nextTick, ref, useId } from 'vue';
import { SlidersHorizontal } from '@lucide/vue';
import { settingsText } from '../../ui-language/settingsText';
import AudioEqualizer from './AudioEqualizer.vue';

const panelId = useId();
const trigger = ref<HTMLButtonElement>();
const panel = ref<HTMLElement>();
const equalizer = ref<InstanceType<typeof AudioEqualizer> | null>(null);
const opened = ref(false);

defineExpose({
  open: () => panel.value?.showPopover(),
  close: () => panel.value?.hidePopover(),
  toggle: () => panel.value?.togglePopover(),
});

function positionPanel(event: Event) {
  if ((event as ToggleEvent).newState !== 'open' || !trigger.value || !panel.value) return;
  const rect = trigger.value.getBoundingClientRect();
  const width = Math.min(448, window.innerWidth - 24);
  const above = Math.max(0, rect.top - 20);
  const below = Math.max(0, window.innerHeight - rect.bottom - 20);
  const openAbove = above >= below;
  Object.assign(panel.value.style, {
    width: `${width}px`,
    left: `${Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))}px`,
    maxHeight: `${openAbove ? above : below}px`,
    top: openAbove ? 'auto' : `${rect.bottom + 8}px`,
    bottom: openAbove ? `${window.innerHeight - rect.top + 8}px` : 'auto',
  });
}

async function onToggle(event: Event) {
  opened.value = (event as ToggleEvent).newState === 'open';
  if (!opened.value) return;
  await nextTick();
  if (opened.value) panel.value?.focus({ preventScroll: true });
}
</script>

<template>
  <button
    ref="trigger" class="icon-button equalizer-trigger" type="button" data-window-no-drag
    :title="settingsText('effects.equalizer')" :aria-label="settingsText('effects.equalizer')"
    aria-haspopup="dialog" :aria-controls="panelId" :aria-expanded="opened" :popovertarget="panelId"
  >
    <SlidersHorizontal :size="18" aria-hidden="true" />
  </button>
  <Teleport to="body">
    <section
      :id="panelId" ref="panel" class="player-equalizer-panel lyrics-dialog-surface" popover="auto" role="dialog" tabindex="-1"
      :aria-label="settingsText('effects.equalizer')" data-window-no-drag @beforetoggle="positionPanel" @toggle="onToggle"
    >
      <header class="equalizer-header">
        <h2>{{ settingsText('effects.equalizer') }}</h2>
        <label>
          <input
            type="checkbox" :checked="equalizer?.enabled" :disabled="!equalizer?.ready"
            @change="equalizer?.setEnabled(($event.target as HTMLInputElement).checked)"
          >
          {{ settingsText(equalizer?.enabled ? 'effects.dialog.enabled' : 'effects.dialog.disabled') }}
        </label>
      </header>
      <AudioEqualizer v-if="opened" ref="equalizer" compact />
    </section>
  </Teleport>
</template>

<style scoped>
.equalizer-trigger[aria-expanded='true'] {
  background: var(--smw-bg-selected);
  color: var(--smw-button-primary);
}
.player-equalizer-panel {
  position: fixed;
  box-sizing: border-box;
  margin: 0;
  padding: 14px;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--smw-border);
  border-radius: 14px;
  background: var(--smw-bg-workspace);
  color: var(--smw-text-primary);
  box-shadow: 0 12px 36px rgb(0 0 0 / 18%);
}
:global(body:has(.mono-window.lyrics-open) .player-equalizer-panel) {
  --smw-bg-panel: var(--smw-bg-elevated);
}
.equalizer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.equalizer-header h2 { margin: 0; font: var(--smw-font-section-title); }
.equalizer-header label { display: flex; align-items: center; gap: 6px; font: var(--smw-font-caption); color: var(--smw-text-secondary); }
.equalizer-header input { margin: 0; accent-color: var(--smw-button-primary); }
</style>
