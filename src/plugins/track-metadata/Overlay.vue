<script setup lang="ts">
import { usePlayerStore } from '../../stores/player';
const player = usePlayerStore();
import { useMetadataSave } from './useSave';
import TrackMetadataDialog from './components/TrackMetadataDialog.vue';
import { useTrackDialogState } from '../track-metadata/useDialogState';
import type { AppTrackDialogsService } from '../../types/appDialogs';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ trackDialogs: AppTrackDialogsService }>();
const { metadataEditingTrack, isSavingTrackMetadata, trackMetadataError } = useTrackDialogState(() => props.trackDialogs);
const { saveTrackMetadata } = useMetadataSave(props.trackDialogs);
</script>

<template>
  <TrackMetadataDialog v-if="metadataEditingTrack" :track="metadataEditingTrack" :locale="player.settings.locale"
    :saving="isSavingTrackMetadata" :error="trackMetadataError"
    @close="trackDialogs.closeMetadata()" @save="saveTrackMetadata($event)" />
</template>
