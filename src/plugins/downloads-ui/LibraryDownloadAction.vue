<script setup lang="ts">
import { computed } from 'vue';
import { useNavigationState } from '../navigation/useState';
import { useDownloadVisibility } from './useVisibility';
import { usePlayerStore } from '../../stores/player';
import { Download } from '@lucide/vue';
import { t } from '../ui-language/i18n';

defineProps<{ onOpenDownloads: () => void }>();
const player = usePlayerStore();
const { activeView } = useNavigationState();
const selected = computed(() => activeView.value === 'downloads');
const visible = useDownloadVisibility();
</script>

<template>
  <button v-if="visible" class="quick-row" :class="{ selected }" type="button" @click="onOpenDownloads">
    <span class="quick-icon"><Download :size="19" /></span>
    <span class="quick-copy"><strong>{{ t(player.settings.locale, 'downloadManager') }}</strong></span>
  </button>
</template>

<style scoped>
.quick-row { display: grid; grid-template-columns: 58px minmax(0, 1fr); column-gap: 4px; align-items: center; height: 48px; padding: 0; box-sizing: border-box; border: 0; border-radius: 8px; background: transparent; color: var(--smw-text-body); font-family: inherit; cursor: pointer; text-align: left; transition: background-color 160ms ease, color 180ms ease; }
.quick-row:hover, .quick-row.selected { background: var(--smw-bg-selected); }
.quick-icon { display: grid; width: 58px; height: 48px; place-items: center; border-radius: 8px; }
.quick-copy { display: grid; gap: 2px; align-content: center; min-width: 0; }
.quick-row strong { font-size: 14px; font-weight: 520; line-height: 1.2; }
</style>
