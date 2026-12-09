<script setup lang="ts">
import { toRef } from 'vue';
import { useDownloadTrackState } from '../useTrackState';
import { CheckCircle2, Download } from '@lucide/vue';
import { uiText } from '../../../ui-language/uiText';
import { useDownloadActions } from '../useActions';
import type { Track } from '../../../../types/music';

const props = defineProps<{ track: Track }>();
const { visible, isDownloaded, isDownloading } = useDownloadTrackState(toRef(props, 'track'));
const { download } = useDownloadActions();
</script>
<template>
  <template v-if="visible">
    <button v-if="isDownloaded" type="button" role="menuitem" disabled><CheckCircle2 :size="16" />{{ uiText('已下载') }}</button>
    <button v-else type="button" role="menuitem" :disabled="!track.path || isDownloading" @click="download(track)"><Download :size="16" />{{ uiText('下载') }}</button>
  </template>
</template>
