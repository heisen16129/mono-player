<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { ref } from 'vue';
import AudioEqualizer from './AudioEqualizer.vue';
import { useBaseDialog } from '../../base-dialog/vue';
const BaseDialog = useBaseDialog();
const equalizer = ref<InstanceType<typeof AudioEqualizer> | null>(null);
defineEmits<{ close: []; modeChange: [name: string] }>();
</script>

<template>
  <Teleport to="body">
  <BaseDialog class="settings-typography" :label="settingsText('effects.title')" :close-label="settingsText('toggle.off')" panel-class="audio-effects-dialog" width="min(882px, calc(100vw - 32px))" max-height="calc(100vh - 48px)" grid-template-rows="auto minmax(0, 1fr)" overflow="hidden" :z-index="160" close-on-overlay @close="$emit('close')">
    <template #header>
      <div class="effects-dialog-title"><h2>{{ settingsText('effects.title') }}</h2><p>{{ settingsText('effects.dialog.subtitle') }}</p></div>
    </template>
    <template #header-actions>
      <label class="enable" :class="{ loading: !equalizer?.ready }">
        {{ settingsText(equalizer?.enabled ? 'effects.dialog.enabled' : 'effects.dialog.disabled') }}
        <input type="checkbox" :checked="equalizer?.enabled" :disabled="!equalizer?.ready" @change="equalizer?.setEnabled(($event.target as HTMLInputElement).checked)">
        <span class="switch"></span>
      </label>
    </template>
    <AudioEqualizer ref="equalizer" @mode-change="$emit('modeChange', $event)" />
  </BaseDialog>
  </Teleport>
</template>

<style scoped>
.effects-dialog-title h2 { margin: 0; font: var(--smw-font-panel-title); }
.effects-dialog-title p { margin: 2px 0 0; font: var(--smw-font-caption); color: var(--smw-text-secondary); }
.enable { display: flex; align-items: center; gap: 12px; font: var(--smw-font-control); color: var(--smw-text-secondary); cursor: pointer; }
.enable.loading { visibility: hidden; }
.enable input { position: absolute; opacity: 0; }
.switch { width: 40px; height: 24px; border-radius: 20px; background: var(--smw-border); padding: 3px; display: block; }
.switch:after { content: ''; display: block; width: 18px; height: 18px; border-radius: 50%; background: var(--smw-bg-workspace); transition: transform .15s; }
.enable input:checked + .switch { background: var(--smw-button-primary); }
.enable input:checked + .switch:after { transform: translateX(16px); }
.enable input:focus-visible + .switch { outline: 2px solid var(--smw-text-primary); }
@media (max-width: 620px) { .enable { font-size: 0; gap: 0; } }
</style>
