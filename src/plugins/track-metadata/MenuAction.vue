<script setup lang="ts">
import { computed, toRef } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { useLocalTrackMenu } from '../track-context-menu/useLocalTrack';
import type { AppTrackDialogsService } from '../../types/appDialogs';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../track-context-menu';
const ctx = usePluginContext();
import { uiText } from '../ui-language/uiText';
import { PencilLine } from '@lucide/vue';
import { isRemoteTrack } from '../playback/utils/playback';
import type { Track } from '../../types/music';
const props = defineProps<{ track: Track; dialogs: AppTrackDialogsService }>();
const player = usePlayerStore();
const localTrackMenu = useLocalTrackMenu(toRef(props, 'track'));
const canEditMetadata = computed(() => localTrackMenu.value && player.settings.enableTrackMetadataEdit);
function open() {
  if (!canEditMetadata.value || isRemoteTrack(props.track)) return;
  props.dialogs.openMetadata(props.track);
  ctx.get('mono.track-context-menu')?.close();
}
</script>
<template>
  <button type="button" role="menuitem" v-if="canEditMetadata" :disabled="!track.path" @click="open">
    <PencilLine :size="16" />{{ uiText('更改元数据') }}
  </button>
</template>
