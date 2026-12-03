<script setup lang="ts">
defineOptions({ inheritAttrs: false });
import { ScanLine } from '@lucide/vue';
import { t } from '../ui-language/i18n';
import { usePlayerStore } from '../../stores/player';
import type { ScanDialogService } from '../../../packages/plugin-contracts/src/scan-dialog';
const props = defineProps<{ locale: string; service: ScanDialogService }>();
const player = usePlayerStore();
function open() { props.service.open(player.settings.musicDirs); }
</script>
<template>
  <button class="icon-button" type="button" :title="t(locale, 'scanLocalMusic')" :aria-label="t(locale, 'scanLocalMusic')" @click="open"><ScanLine :size="17" /></button>
</template>
<style scoped>
.icon-button { width: 28px; height: 28px; }
</style>
