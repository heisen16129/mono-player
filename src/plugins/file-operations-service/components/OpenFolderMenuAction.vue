<script setup lang="ts">
import { isRemoteTrack } from '../../playback/utils/playback';
import type {} from '../../downloads-ui/menu';
import { FolderOpen } from '@lucide/vue';
import type { Track } from '../../../types/music';
import { usePlayerStore } from '../../../stores/player';
import { getErrorMessage } from '../../../utils/error';
import { usePluginContext } from '../../remote-client/vue';
import { uiText } from '../../ui-language/uiText';
import type {} from '../index';
import type {} from '../../track-context-menu';

defineProps<{ track: Track | null }>();
const ctx = usePluginContext();
const player = usePlayerStore();
async function openFolder(track: Track) {
  const trackMenu=ctx.get('mono.track-context-menu'),downloadMenu=ctx.get('mono.downloads-ui.menu');
  const previousTrackMenu=trackMenu?.getSnapshot(),previousDownloadMenu=downloadMenu?.getSnapshot();
  try {
    const service=ctx.get('mono.file-operations-service');
    if(!service)throw new Error('文件操作服务不可用');
    await service.revealFile(track.path);
  } catch (error) {
    player.error = getErrorMessage(error);
  } finally {
    if(trackMenu?.getSnapshot()===previousTrackMenu)trackMenu?.close();
    if(downloadMenu?.getSnapshot()===previousDownloadMenu)downloadMenu?.close();
  }
}
</script>

<template>
  <button v-if="track && !isRemoteTrack(track)" type="button" role="menuitem" :disabled="!track.path" @click="openFolder(track)">
    <FolderOpen :size="16" />{{ uiText('打开歌曲所在文件夹') }}
  </button>
</template>
