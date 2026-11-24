<script setup lang="ts">
import View from './components/ScanDialog.vue';
import { useScanDialogState } from './useDialogState';
import type { ScanDialogService } from '../../../packages/plugin-contracts/src/scan-dialog';
import type { AppDialogsHostProps,AppDialogsHostListeners } from '../../types/appDialogs';
const props=defineProps<{service:ScanDialogService;dialogs:{props:AppDialogsHostProps;listeners:AppDialogsHostListeners}}>();
const state=useScanDialogState(()=>props.service,()=>props.dialogs.props.locale);
</script>
<template><View v-if="state.isScanDialogOpen.value" :folders="state.scanFolders.value" :locale="dialogs.props.locale" :confirming="state.isConfirmingScan.value" :canceling="state.isCancelingScan.value" :progress-text="state.scanProgressText.value" @close="service.close()" @add-folder="dialogs.listeners.onAddScanFolder()" @cancel="dialogs.listeners.onCancelScanFolders()" @remove-folder="dialogs.listeners.onRemoveScanFolder($event)" @confirm="dialogs.listeners.onConfirmScanFolders()" @update-folder-checked="service.setChecked" /></template>
