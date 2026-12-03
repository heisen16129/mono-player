<script setup lang="ts">
import { usePlayerStore } from '../../stores/player';
const player = usePlayerStore();
import { useScanActions } from './useActions';
import View from './components/ScanDialog.vue';
import { useScanDialogState } from './useDialogState';
import type { ScanDialogService } from '../../../packages/plugin-contracts/src/scan-dialog';
const props=defineProps<{service:ScanDialogService}>();
const state=useScanDialogState(()=>props.service,()=>player.settings.locale);
const { addScanFolder, cancelScanFolders, removeScanFolder, confirmScanFolders } = useScanActions(props.service);
</script>
<template><View v-if="state.isScanDialogOpen.value" :folders="state.scanFolders.value" :locale="player.settings.locale" :confirming="state.isConfirmingScan.value" :canceling="state.isCancelingScan.value" :progress-text="state.scanProgressText.value" @close="service.close()" @add-folder="addScanFolder()" @cancel="cancelScanFolders()" @remove-folder="removeScanFolder($event)" @confirm="confirmScanFolders()" @update-folder-checked="service.setChecked" /></template>
