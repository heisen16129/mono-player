<script setup lang="ts">
import { shallowRef,onScopeDispose } from 'vue';
import type {} from '../image-cropper';
import { usePluginContext } from '../remote-client/vue';
const View = usePluginContext()['mono.image-cropper'].component;
import type { AppPlaylistDialogsService,AppDialogsHostProps,AppDialogsHostListeners } from '../../types/appDialogs';
const props=defineProps<{service:AppPlaylistDialogsService;dialogs:{props:AppDialogsHostProps;listeners:AppDialogsHostListeners}}>();
const state=shallowRef(props.service.getSnapshot());
onScopeDispose(props.service.subscribe(()=>{state.value=props.service.getSnapshot();}));
async function chooseImage() {
  const selection = props.service.beginCoverSelection();
  if (!selection) return;
  const targetId = state.value.playlistCoverCropTargetId;
  const path = await props.service.selectCoverFile();
  if (path) props.service.acceptCoverSelection(selection, path, targetId);
}
</script>
<template><View v-if="state.isPlaylistCoverCropOpen" :image-path="state.playlistCoverCropImagePath" :saving="state.isSavingPlaylistCoverCrop" :can-search-image="false" can-choose-image @choose-image="chooseImage" @close="service.closeCrop()" @confirm="dialogs.listeners.onSavePlaylistCoverCrop($event)" /></template>
