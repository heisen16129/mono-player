<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import { computed } from 'vue';
import { SlotOutlet } from '../../ui-slots/renderer';
import { createDownloadTrack } from '../utils/downloadedTrack';
import type { DownloadItemContextMenuProps } from '../types/downloadManager';
import { artistLabel } from '../../../utils/artist';
import type {} from '../../base-context-menu';
import { usePluginContext } from '../../remote-client/vue';
const BaseContextMenu = usePluginContext()['mono.base-context-menu'].component;
import TrackContextMenuMeta from './TrackContextMenuMeta.vue';

const props = defineProps<DownloadItemContextMenuProps>();
const track = computed(() => props.menu.item.status === 'downloaded' && props.menu.item.filePath ? createDownloadTrack(props.menu.item) : null);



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
      <SlotOutlet name="downloads.menu.actions" :slot-props="{ item: menu.item, track }" />
    </div>
  </BaseContextMenu>
</template>
