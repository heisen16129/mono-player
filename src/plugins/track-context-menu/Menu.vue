<script setup lang="ts">
import { uiText } from '../ui-language/uiText';
import { CheckCircle2, Clock3, Download, FolderOpen, Heart, ListPlus, PlayCircle, Trash2 } from '@lucide/vue';
import { t } from '../../i18n';
import type { TrackContextMenuEmits, TrackContextMenuProps } from '../../types/appContextMenus';
import type { Track } from '../../types/music';
import { artistLabel } from '../../utils/artist';
import { SlotOutlet } from '../ui-renderer/renderer';
import type {} from '../base-context-menu';
import { usePluginContext } from '../remote-client/vue';
const BaseContextMenu = usePluginContext()['mono.base-context-menu'].component;
import TrackContextMenuMeta from './components/TrackContextMenuMeta.vue';

const props = defineProps<TrackContextMenuProps>();

const emit = defineEmits<TrackContextMenuEmits>();

function getTrackSourceLabel(track: Track) {
  return track.sourceName
    ?? pluginIdFromPath(track.path)
    ?? (uiText('本地'));
}

function getTrackSourceId(track: Track) {
  return track.sourceId ?? String(track.id).padStart(10, '0');
}

function isOnlineTrack(track: Track) {
  return Boolean(track.sourceName) || track.path.startsWith('plugin://') || /^https?:\/\//i.test(track.path);
}

function pluginIdFromPath(path: string) {
  const match = path.match(/^plugin:\/\/([^/]+)/);
  return match?.[1] ?? null;
}
</script>

<template>
  <BaseContextMenu :x="menu.x" :y="menu.y">
    <TrackContextMenuMeta
      :album-label="menu.track.album || t(locale, 'localMusic')"
      :artist-label="artistLabel(menu.track.artist, t(locale, 'unknownArtist'))"
      :source-id="getTrackSourceId(menu.track)"
      :source-label="getTrackSourceLabel(menu.track)"
    />
    <div class="context-menu-actions">
      <button type="button" role="menuitem" :disabled="!menu.track.path" @click="emit('queueNext', menu.track)">
        <PlayCircle :size="16" />
        {{ uiText('下一首播放') }}
      </button>
      <button type="button" role="menuitem" :disabled="!menu.track.path" @click="emit('addToPlaylist', menu.track)">
        <ListPlus :size="16" />
        {{ uiText('添加到歌单') }}
      </button>
      <button type="button" role="menuitem" :disabled="isFavorite" @click="emit('addToFavorite', menu.track)">
        <Heart :size="16" />
        {{ isFavorite ? uiText('已收藏') : uiText('添加到收藏') }}
      </button>
      <button type="button" role="menuitem" v-if="isOnlineTrack(menu.track) && isDownloaded" disabled>
        <CheckCircle2 :size="16" />
        {{ uiText('已下载') }}
      </button>
      <button type="button" role="menuitem" v-if="isOnlineTrack(menu.track) && !isDownloaded" :disabled="!menu.track.path" @click="emit('downloadTrack', menu.track)">
        <Download :size="16" />
        {{ uiText('下载') }}
      </button>
      <button type="button" role="menuitem" v-if="!isOnlineTrack(menu.track)" :disabled="!menu.track.path" @click="emit('queueLast', menu.track)">
        <ListPlus :size="16" />
        {{ uiText('添加到播放队列') }}
      </button>
      <button type="button" role="menuitem" v-if="activePlaylistId" @click="emit('removeFromPlaylist', menu.track)">
        <Trash2 :size="16" />
        {{ uiText('从歌单内删除') }}
      </button>
      <SlotOutlet v-if="!isOnlineTrack(menu.track)" name="track.menu.edit-actions"
        :track="menu.track" :can-edit-metadata="canEditMetadata" :can-change-cover="canChangeCover"
        :edit-metadata="(track: Track) => emit('editMetadata', track)" :change-cover="(track: Track) => emit('changeCover', track)" />
      <button type="button" role="menuitem" v-if="canRefreshDuration && !isOnlineTrack(menu.track)" :disabled="!menu.track.path" @click="emit('refreshDuration', menu.track)">
        <Clock3 :size="16" />
        {{ uiText('重新读取歌曲时长') }}
      </button>
      <button type="button" role="menuitem" v-if="!isOnlineTrack(menu.track)" :disabled="!menu.track.path" @click="emit('openFolder', menu.track)">
        <FolderOpen :size="16" />
        {{ uiText('打开歌曲所在文件夹') }}
      </button>
    </div>
  </BaseContextMenu>
</template>
