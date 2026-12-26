<script setup lang="ts">
import { useCoverActions } from './useActions';
import type {} from '../image-cropper';
import { usePluginContext } from '../remote-client/vue';
const CoverCropDialog = usePluginContext()['mono.image-crop.dialog'].component;
import { useTrackDialogState } from '../track-metadata/useDialogState';
import type { AppTrackDialogsService } from '../../types/appDialogs';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ trackDialogs: AppTrackDialogsService }>();
const { coverCropTrack, coverCropImagePath, isSavingCoverCrop } = useTrackDialogState(() => props.trackDialogs);
const { chooseImage, save } = useCoverActions(props.trackDialogs);
</script>
<template>
  <CoverCropDialog v-if="coverCropTrack && coverCropImagePath" can-choose-image
    :search-query="[coverCropTrack.title, ...coverCropTrack.artist].join(' ')"
    :image-path="coverCropImagePath" :saving="isSavingCoverCrop"
    @choose-image="chooseImage()" @close="trackDialogs.closeCover()"
    @confirm="save($event)" />
</template>
