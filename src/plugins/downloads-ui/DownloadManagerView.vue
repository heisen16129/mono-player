<script setup lang="ts">
import { computed, ref, shallowRef, onScopeDispose } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import type {} from './menu';
import DownloadItemContextMenu from './components/DownloadItemContextMenu.vue';
import DownloadManagerContent from './components/DownloadManagerContent.vue';
import DownloadManagerTabs from './components/DownloadManagerTabs.vue';
import { type DownloadManagerTab, useDownloadManagerItems } from './composables/useDownloadManagerItems';
import type {
  DownloadManagerContentProps,
  DownloadManagerViewProps,
} from './types/downloadManager';
import type { Track } from '../../types/music';

const props = defineProps<DownloadManagerViewProps>();


const activeTab = ref<DownloadManagerTab>('downloaded');
const menu = usePluginContext()['mono.downloads-ui.menu'];
const downloadContextMenu = shallowRef(menu.getSnapshot());
onScopeDispose(menu.subscribe(() => { downloadContextMenu.value = menu.getSnapshot(); }));
const downloadTabs = [
  { id: 'downloaded', label: '已下载' },
  { id: 'downloading', label: '下载中' },
];
const { downloadItemForTrack, visibleTracks } = useDownloadManagerItems(activeTab);

const downloadEmptyMessage = computed(() => {
  return activeTab.value === 'downloaded' ? '还没有已下载歌曲' : '当前没有下载任务';
});

function closeDownloadContextMenu() {
  menu.close();
}

function downloadRowClass(track: Track) {
  return {
    'is-context-open': downloadContextMenu.value?.item.id === downloadItemForTrack(track)?.id,
  };
}

const downloadManagerContentProps = computed<DownloadManagerContentProps>(() => ({
  activeTrack: props.activeTrack,
  downloadItemForTrack,
  emptyMessage: downloadEmptyMessage.value,
  favoriteTrackIds: props.favoriteTrackIds,
  isPlaying: props.isPlaying,
  rowClass: downloadRowClass,
  showFavoriteAction: activeTab.value === 'downloaded',
  tracks: visibleTracks.value,
}));

function selectDownloadTab(tab: string | null) {
  if (tab === 'downloaded' || tab === 'downloading') activeTab.value = tab;
}
</script>

<template>
  <section class="download-manager-view content-page" @click="closeDownloadContextMenu">
    <DownloadItemContextMenu
      v-if="downloadContextMenu"
      :menu="downloadContextMenu"
    />

    <DownloadManagerTabs label="涓嬭浇绠＄悊" :items="downloadTabs" :model-value="activeTab" @select="selectDownloadTab" />

    <DownloadManagerContent
      v-bind="{ ...downloadManagerContentProps }"
    />
  </section>
</template>

<style scoped>
.download-manager-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  overflow: hidden;
  padding-block: 22px 24px;
  background: var(--smw-bg-workspace);
}
</style>
