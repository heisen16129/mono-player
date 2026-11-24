<script setup lang="ts">
import TrackMetadataDialog from './components/TrackMetadataDialog.vue';
import { useTrackDialogState } from '../track-metadata/useDialogState';
import type { AppTrackDialogsService, AppDialogsHostProps, AppDialogsHostListeners } from '../../types/appDialogs';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ trackDialogs: AppTrackDialogsService; dialogs: { props: AppDialogsHostProps; listeners: AppDialogsHostListeners } }>();
const { metadataEditingTrack, isSavingTrackMetadata, trackMetadataError } = useTrackDialogState(() => props.trackDialogs);
</script>

<template>
  <TrackMetadataDialog v-if="metadataEditingTrack" :track="metadataEditingTrack" :locale="dialogs.props.locale"
    :saving="isSavingTrackMetadata" :error="trackMetadataError"
    @close="trackDialogs.closeMetadata()" @save="dialogs.listeners.onSaveTrackMetadata($event)" />
</template>
