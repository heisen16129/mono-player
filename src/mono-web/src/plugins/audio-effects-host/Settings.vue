<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { SlotOutlet } from '../ui-slots/renderer';
import type { AudioHostState } from './types';
import type { PanelSnapshot } from '../ui-settings/panelSnapshot';
const props = defineProps<{ snapshot: PanelSnapshot<AudioHostState> }>();
const { value: state, error } = props.snapshot;
</script>
<template>
 <details class="audio-host-settings">
  <summary><span>{{ settingsText('effects.title') }}</span><small>{{ settingsText('effects.description') }}</small></summary>
  <div v-if="state" class="host-options">
   <SlotOutlet v-if="state.selectedId" name="audio-effects.panels" :entry-key="state.selectedId" />
  </div>
  <p v-if="error" role="alert">{{error}}</p>
 </details>
</template>
<style scoped>
.audio-host-settings{padding:12px;border:1px solid var(--smw-border);border-radius:12px;background:var(--smw-bg-panel);color:var(--smw-text-primary)}summary{position:relative;padding-right:24px;list-style:none;cursor:pointer;font: var(--smw-font-section-title);}summary::-webkit-details-marker{display:none}summary small,.status{display:block;margin-top:3px;font: var(--smw-font-caption);color:var(--smw-text-secondary)}.host-options{display:grid;gap:10px;margin-top:12px}[role=alert]{font: var(--smw-font-caption);color:var(--smw-text-secondary)}
</style>
