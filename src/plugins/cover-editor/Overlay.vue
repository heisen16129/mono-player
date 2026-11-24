<script setup lang="ts">
import type {} from '../image-cropper';
import { usePluginContext } from '../remote-client/vue';
const CoverCropDialog = usePluginContext()['mono.image-cropper'].component;
import { useTrackDialogState } from '../track-metadata/useDialogState';
import type { AppTrackDialogsService, AppDialogsHostProps, AppDialogsHostListeners } from '../../types/appDialogs';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ trackDialogs: AppTrackDialogsService; dialogs: { props: AppDialogsHostProps; listeners: AppDialogsHostListeners } }>();
const { coverCropTrack, coverCropImagePath, isSavingCoverCrop } = useTrackDialogState(() => props.trackDialogs);
</script>
<template>
  <CoverCropDialog v-if="coverCropTrack && coverCropImagePath" can-choose-image
    :search-query="[coverCropTrack.title, ...coverCropTrack.artist].join(' ')"
    :image-path="coverCropImagePath" :saving="isSavingCoverCrop"
    @choose-image="dialogs.listeners.onChooseTrackCoverImage()" @close="trackDialogs.closeCover()"
    @confirm="dialogs.listeners.onSaveCoverCrop($event)" />
</template>
