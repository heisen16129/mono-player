<script setup lang="ts">
import { readSetting, saveSetting } from '../../plugin-host/ui/featureSettings';
import { SlotOutlet } from '../ui-slots/renderer';
import { computed } from 'vue';
import GeneralBehaviorSettings from './components/GeneralBehaviorSettings.vue';

const locale = computed(() => readSetting('locale'));

</script>

<template>
  <section class="general-settings">
    <GeneralBehaviorSettings
      :close-action="readSetting('closeAction')"
      :locale="locale"
      @set-close-action="value => saveSetting('closeAction', value)"
    />

    <SlotOutlet name="settings.general.extensions" />
  </section>
</template>

<style scoped>
.general-settings {
  container-type: inline-size;
  display: grid;
  gap: 8px;
  min-width: 0;
  color: var(--smw-text-primary);
}

.general-settings :deep(.general-card) {
  min-width: 0;
  border: 1px solid var(--smw-border);
  border-radius: var(--smw-overlay-radius, 10px);
  background: var(--smw-bg-panel);
  color: inherit;
}

.general-settings :deep(.general-card > .general-heading),
.general-settings :deep(.general-card > summary) {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-direction: row;
  position: relative;
  min-height: 40px;
  margin: 0;
  padding: 8px 11px;
  font: var(--smw-font-section-title);
}

.general-settings :deep(.general-card > summary) { list-style: none; cursor: pointer; border-radius: var(--smw-overlay-radius, 10px); }
.general-settings :deep(.general-card > summary:hover) { background: var(--smw-bg-hover); }
.general-settings :deep(.general-card > summary::-webkit-details-marker) { display: none; }

.general-settings :deep(.general-card > .general-card-body) {
  display: grid;
  gap: 9px;
  margin: 0;
  padding: 0 11px 11px;
}

.general-settings :deep(.general-segments) {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  overflow: hidden;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
}
.general-settings :deep(.general-segment) {
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 35px;
  box-sizing: border-box;
  padding: 5px 3px;
  background: var(--smw-bg-input);
  font: var(--smw-font-control);
  text-align: center;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.general-settings :deep(.general-segment + .general-segment) { border-inline-start: 1px solid var(--smw-border); }
.general-settings :deep(.general-segment input) { position: absolute; width: 1px; height: 1px; opacity: 0; }
.general-settings :deep(.general-segment:has(:checked)) { background: var(--smw-bg-selected); font-weight: 700; }
.general-settings :deep(.general-segment:has(:focus-visible)) { outline: 2px solid var(--smw-button-primary); outline-offset: -2px; }

.general-settings :deep(.general-switches) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.general-settings :deep(.general-switch) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
  min-height: 39px;
  padding: 6px 11px;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
  color: inherit;
  font: var(--smw-font-control);
  text-align: start;
  cursor: pointer;
}
.general-settings :deep(.general-switch[aria-checked="true"]) { background: var(--smw-bg-selected); }
.general-settings :deep(.general-segment:hover),
.general-settings :deep(.general-switch:not(:disabled):hover) { background: var(--smw-bg-hover); }
.general-settings :deep(.general-switch:disabled) { opacity: .55; cursor: default; }
.general-settings :deep(.general-switch:focus-visible),
.general-settings :deep(summary:focus-visible) { outline: 2px solid var(--smw-button-primary); outline-offset: -2px; }
.general-settings :deep(.general-dot) {
  flex: 0 0 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--smw-text-secondary);
}
.general-settings :deep([aria-checked="true"] > .general-dot) { background: var(--smw-button-primary); }

.general-settings :deep(.general-switches > .general-switch:last-child:nth-child(odd)) { grid-column: 1 / -1; }

@container (max-width: 260px) {
  .general-settings :deep(.general-switches) { grid-template-columns: minmax(0, 1fr); }
}
</style>
