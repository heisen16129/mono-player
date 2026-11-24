<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import { FolderOpen, ListPlus, PauseCircle, PlayCircle, RotateCcw, Trash2, XCircle } from '@lucide/vue';
import type { DownloadItemContextMenuEmits, DownloadItemContextMenuProps } from '../../../types/downloadManager';
import { artistLabel } from '../../../utils/artist';
import type {} from '../../base-context-menu';
import { usePluginContext } from '../../remote-client/vue';
const BaseContextMenu = usePluginContext()['mono.base-context-menu'].component;
import TrackContextMenuMeta from './TrackContextMenuMeta.vue';

defineProps<DownloadItemContextMenuProps>();

const emit = defineEmits<DownloadItemContextMenuEmits>();

</script>

<template>
  <BaseContextMenu :x="menu.x" :y="menu.y">
    <TrackContextMenuMeta
      :album-label="menu.item.album || uiText('本地下载')"
      :artist-label="artistLabel(menu.item.artist, uiText('未知作者'))"
      :source-id="menu.item.sourceId"
      :source-label="menu.item.sourceName"
    />
    <div class="context-menu-actions">
      <button type="button" role="menuitem" v-if="menu.item.status === 'failed'" @click="emit('retryDownload', menu.item)">
        <RotateCcw :size="16" />
        {{ uiText('重试') }}
      </button>
      <button type="button" role="menuitem" v-if="menu.item.status === 'paused'" @click="emit('resumeDownload', menu.item)">
        <PlayCircle :size="16" />
        {{ uiText('继续') }}
      </button>
      <button type="button" role="menuitem" v-if="menu.item.status === 'downloading'" @click="emit('pauseDownload', menu.item)">
        <PauseCircle :size="16" />
        {{ uiText('暂停') }}
      </button>
      <button type="button" role="menuitem" v-if="menu.item.status === 'downloaded'" :disabled="!menu.item.filePath" @click="emit('queueNext', menu.item)">
        <PlayCircle :size="16" />
        {{ uiText('下一首播放') }}
      </button>
      <button type="button" role="menuitem" v-if="menu.item.status === 'downloaded'" :disabled="!menu.item.filePath" @click="emit('addToPlaylist', menu.item)">
        <ListPlus :size="16" />
        {{ uiText('添加到歌单') }}
      </button>
      <button type="button" role="menuitem" v-if="menu.item.status === 'downloaded'" @click="emit('deleteDownload', menu.item)">
        <Trash2 :size="16" />
        {{ uiText('删除本地下载') }}
      </button>
      <button type="button" role="menuitem" @click="emit('clearRecord', menu.item)">
        <XCircle :size="16" />
        {{ uiText('清除记录') }}
      </button>
      <button type="button" role="menuitem" v-if="menu.item.status === 'downloaded'" :disabled="!menu.item.filePath" @click="emit('openFolder', menu.item)">
        <FolderOpen :size="16" />
        {{ uiText('打开歌曲所在文件夹') }}
      </button>
    </div>
  </BaseContextMenu>
</template>
