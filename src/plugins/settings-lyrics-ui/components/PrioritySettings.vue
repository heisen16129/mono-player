<script setup lang="ts">
import { usePlayerStore } from '../../../stores/player';
import { SlotOutlet } from '../../ui-slots/renderer';
const player = usePlayerStore();
</script>

<template>
  <details class="priority-settings" open>
    <summary>{{ player.settings.locale === 'en-US' ? 'Priority selection' : '优先级选择' }}</summary>
    <div class="priority-options">
      <SlotOutlet name="settings.lyrics.priorities" />
    </div>
  </details>
</template>

<style scoped>
.priority-settings { min-width: 0; padding: 12px; border: 1px solid var(--smw-border); border-radius: 12px; background: var(--smw-bg-panel); }
summary { position: relative; padding-right: 20px; list-style: none; color: var(--smw-text-primary); font: var(--smw-font-section-title);  cursor: pointer; }
summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.priority-settings[open] > summary::after { content: '▾'; }
.priority-options { display: grid; gap: 12px; margin-top: 14px; }
</style>
