<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { usePluginContext } from '../../remote-client/vue';
import type { NavigationService } from '../../../../packages/plugin-contracts/src/navigation';
import { Music2, UserRound } from '@lucide/vue';
import { t } from '../../ui-language/i18n';
import { SlotOutlet } from '../../ui-slots/renderer';

const ctx = usePluginContext();
const openLibrary = () => (ctx.get('mono.navigation') as NavigationService).open('page.library-home');
defineProps<{
  summary: string;
  title: string;
}>();
</script>

<template>
  <div class="panel-title artists-list-head">
    <h1>
      {{ title }}
    </h1>
    <div class="header-actions">
      <button class="icon-button" type="button" :title="t(readSetting('locale'), 'musicLibrary')" :aria-label="t(readSetting('locale'), 'musicLibrary')" @click="openLibrary"><Music2 :size="18" /></button>
      <button class="icon-button" type="button" :title="title" :aria-label="title" aria-pressed="true"><UserRound :size="18" /></button>
      <SlotOutlet name="artists.header-actions" :slot-props="{ locale: readSetting('locale') }" />
    </div>
    <span class="artist-summary">{{ summary }}</span>
  </div>
</template>

<style scoped>
.panel-title {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: 28px auto;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
}

.panel-title h1 {
  margin: 0;
  font: var(--smw-font-panel-title);
}

.header-actions {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}

.header-actions .icon-button {
  width: 28px;
  height: 28px;
}

.artist-summary {
  grid-column: 1 / -1;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
